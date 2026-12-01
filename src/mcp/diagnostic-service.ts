import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync } from "node:fs";
import { createServer, type Socket } from "node:net";
import { isAbsolute, join } from "node:path";
import { createInterface } from "node:readline";
import { DatabaseSync } from "node:sqlite";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema, ToolSchema } from "@modelcontextprotocol/sdk/types.js";
import type { CallToolRequest, CallToolResult, Tool } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod/v4";

const institutionCode = "DEMO-001";
const time = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
const query = z.strictObject({ institutionCode: z.literal(institutionCode) });
const update = query.extend({ start: time, end: time });
const queryTool = "bbgu_diagnostic_get_shift";
const updateTool = "bbgu_diagnostic_update_shift";
const approvalLifetimeMs = 5 * 60_000;

const tools: Tool[] = [
  {
    name: queryTool,
    description: "查詢虛構機構 DEMO-001 的離線測試班別。",
    inputSchema: ToolSchema.shape.inputSchema.parse(z.toJSONSchema(query)),
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: updateTool,
    description: "請求更新虛構機構 DEMO-001 的班別。收到 confirmation_required 時，請本人在 BBGU 操作員終端核准，再以相同參數重試。",
    inputSchema: ToolSchema.shape.inputSchema.parse(z.toJSONSchema(update)),
    annotations: { destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
];

interface PendingApproval {
  id: string;
  client: Socket;
  start: string;
  end: string;
  expiresAt: number;
  approved: boolean;
}

function diagnosticError(code: string): CallToolResult {
  return { isError: true, content: [{ type: "text", text: code }] };
}

function diagnosticResult(data: Record<string, unknown>): CallToolResult {
  return { content: [{ type: "text", text: JSON.stringify(data) }], structuredContent: data };
}

async function start(socketPath: string, fixtureParent: string): Promise<void> {
  process.umask(0o077);
  const fixture = mkdtempSync(join(fixtureParent, "bbgu-diagnostics-"));
  const db = new DatabaseSync(join(fixture, "diagnostics.sqlite"));
  try {
    db.exec(`
      CREATE TABLE shift (
        institution_code TEXT PRIMARY KEY,
        start_time TEXT NOT NULL,
        end_time TEXT NOT NULL,
        private_marker TEXT NOT NULL
      )
    `);
    db.prepare("INSERT INTO shift VALUES (?, ?, ?, ?)").run(
      institutionCode, "09:00", "12:00", "BBGU_SYNTHETIC_SQLITE_MARKER",
    );
    const readShift = db.prepare(
      "SELECT institution_code AS institutionCode, start_time AS start, end_time AS end FROM shift WHERE institution_code = ?",
    );
    const writeShift = db.prepare("UPDATE shift SET start_time = ?, end_time = ? WHERE institution_code = ?");
    let pending: PendingApproval | undefined;

    const handleCall = (client: Socket, { params }: CallToolRequest): CallToolResult => {
      try {
        if (params.name === queryTool) {
          if (!query.safeParse(params.arguments).success) return diagnosticError("INVALID_ARGUMENTS");
          const shift = readShift.get(institutionCode);
          return shift ? diagnosticResult(shift) : diagnosticError("FIXTURE_UNAVAILABLE");
        }
        if (params.name !== updateTool) return diagnosticError("UNKNOWN_TOOL");

        const request = update.safeParse(params.arguments);
        if (!request.success || request.data.start >= request.data.end) return diagnosticError("INVALID_ARGUMENTS");
        const shift = readShift.get(institutionCode);
        if (!shift) return diagnosticError("FIXTURE_UNAVAILABLE");
        const { start, end } = request.data;
        if (shift.start === start && shift.end === end) return diagnosticResult(shift);

        if (pending && pending.expiresAt <= Date.now()) pending = undefined;
        if (!pending) {
          pending = { id: randomUUID(), client, start, end, expiresAt: Date.now() + approvalLifetimeMs, approved: false };
          console.log(`BBGU_APPROVAL_REQUIRED ${pending.id} ${institutionCode} ${shift.start}–${shift.end} → ${start}–${end}`);
        }
        if (pending.client !== client || pending.start !== start || pending.end !== end) {
          return diagnosticError("ANOTHER_UPDATE_PENDING");
        }
        if (!pending.approved) return diagnosticResult({ status: "confirmation_required", requestId: pending.id });

        pending = undefined;
        if (writeShift.run(start, end, institutionCode).changes !== 1) return diagnosticError("FIXTURE_UNAVAILABLE");
        return diagnosticResult(request.data);
      } catch {
        return diagnosticError("FIXTURE_UNAVAILABLE");
      }
    };

    const sockets = new Set<Socket>();
    const listener = createServer((socket) => {
      sockets.add(socket);
      const server = new Server({ name: "bbgu-offline-diagnostics", version: "0.2.0" }, { capabilities: { tools: {} } });
      server.onerror = () => process.stderr.write("BBGU_DIAGNOSTIC_PROTOCOL_ERROR\n");
      server.setRequestHandler(ListToolsRequestSchema, () => ({ tools }));
      server.setRequestHandler(CallToolRequestSchema, (request) => handleCall(socket, request));
      socket.on("error", () => socket.destroy());
      socket.once("close", () => {
        sockets.delete(socket);
        if (pending?.client === socket) pending = undefined;
        void server.close().catch(() => {});
      });
      void server.connect(new StdioServerTransport(socket, socket, { maxBufferSize: 16_384 })).catch(() => socket.destroy());
    });
    listener.maxConnections = 4;
    await once(listener.listen(socketPath), "listening");

    // This input belongs to the separately started operator process, never to a socket client.
    const operator = createInterface({ input: process.stdin });
    operator.on("line", (line) => {
      if (!pending || pending.approved || pending.expiresAt <= Date.now() || line.trim() !== `approve ${pending.id}`) {
        console.log("BBGU_APPROVAL_REJECTED");
        return;
      }
      pending.approved = true;
      console.log(`BBGU_APPROVED ${pending.id}`);
    });
    const closed = once(listener, "close");
    const stop = () => operator.close();
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
    operator.once("close", () => {
      pending = undefined;
      listener.close();
      for (const socket of sockets) socket.destroy();
    });
    console.log("BBGU_DIAGNOSTIC_READY");
    try {
      await closed;
    } finally {
      process.off("SIGINT", stop);
      process.off("SIGTERM", stop);
    }
  } finally {
    db.close();
  }
}

const [socketPath, fixtureParent] = process.argv.slice(2);
if (process.argv.length !== 4 || !socketPath || !fixtureParent || !isAbsolute(socketPath) || !isAbsolute(fixtureParent)) {
  process.stderr.write("BBGU_DIAGNOSTIC_SERVICE_PATHS_REQUIRED\n");
  process.exitCode = 2;
} else {
  try {
    await start(socketPath, fixtureParent);
  } catch {
    process.stderr.write("BBGU_DIAGNOSTIC_SERVICE_START_FAILED\n");
    process.exitCode = 1;
  }
}
