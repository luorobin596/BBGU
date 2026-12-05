import { spawn } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema, ErrorCode, ListToolsRequestSchema, McpError, type CallToolResult,
} from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { DiagnosticShifts, institutionInput, requestId, shiftInput, type DiagnosticGrant } from "../records/diagnostic-shifts.js";

const writer = fileURLToPath(new URL("../cli/diagnostic-write.js", import.meta.url));
const requestInput = z.strictObject({ requestId });
const endpoints = {
  bbgu_diagnostic_get_shift: { input: institutionInput, description: "查詢虛構機構 DEMO-001 班別。" },
  bbgu_diagnostic_propose_shift: { input: shiftInput, description: "提出虛構班別變更，回傳待核准請求。" },
  bbgu_diagnostic_apply_shift: { input: requestInput, description: "在同一對話請本人核准指定的虛構班別變更。" },
  bbgu_diagnostic_get_result: { input: requestInput, description: "查詢同一筆虛構請求的已提交結果。" },
};
const tools = Object.entries(endpoints).map(([name, { input, description }]) => ({
  name, description, inputSchema: z.toJSONSchema(input),
}));

function reply(content: Record<string, unknown>, isError = false): CallToolResult {
  return { content: [{ type: "text", text: JSON.stringify(content) }], structuredContent: content, isError };
}

function notApplied(code: string, id: string) {
  return reply({ status: "not_applied", code, requestId: id });
}

async function runWriter(root: string, approval: DiagnosticGrant, signal: AbortSignal) {
  const child = spawn(process.execPath, [writer, "--apply", root], {
    stdio: ["pipe", "ignore", "ignore"], windowsHide: true, signal,
    env: process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {},
  });
  const closed = once(child, "close");
  child.stdin.on("error", () => { /* A child that cannot read the grant must leave no committed result. */ });
  child.stdin.end(JSON.stringify(approval));
  await closed;
}

export async function serveDesktopDiagnostics(root: string, confirmationTimeout = 55_000) {
  const db = new DiagnosticShifts(root);
  const server = new Server({ name: "bbgu-desktop-diagnostics", version: "0.1.0" }, { capabilities: { tools: {} } });
  server.onclose = () => db.close();
  server.onerror = () => process.stderr.write("BBGU_DIAGNOSTIC_PROTOCOL_ERROR\n");
  server.setRequestHandler(ListToolsRequestSchema, () => ({ tools }));
  server.setRequestHandler(CallToolRequestSchema, async ({ params }, { requestId: callId, signal }) => {
    try {
      switch (params.name) {
        case "bbgu_diagnostic_get_shift":
          if (!institutionInput.safeParse(params.arguments).success) break;
          return reply({ status: "ok", ...db.read() });
        case "bbgu_diagnostic_propose_shift": {
          const input = shiftInput.safeParse(params.arguments);
          if (!input.success) break;
          const { requestId: id, institutionCode, previousStart, previousEnd, start, end } = db.propose(input.data);
          return reply({ status: "pending_approval", requestId: id, institutionCode, previousStart, previousEnd, start, end });
        }
        case "bbgu_diagnostic_get_result": {
          const input = requestInput.safeParse(params.arguments);
          if (!input.success) break;
          const result = db.result(input.data.requestId);
          return result ? reply({ status: "applied", ...result })
            : reply({ status: "no_committed_result", requestId: input.data.requestId });
        }
        case "bbgu_diagnostic_apply_shift": {
          const input = requestInput.safeParse(params.arguments);
          if (!input.success) break;
          const { requestId: id } = input.data;
          const approval = db.claim(id);
          if (!approval) return notApplied("request_closed", id);
          let pending: ReturnType<DiagnosticShifts["pending"]>;
          try {
            pending = db.pending(id);
          } catch {
            return notApplied("request_mismatch", id);
          }
          let decision;
          try {
            decision = await server.elicitInput({
              mode: "form",
              message: [
                `核准虛構班別變更 ${id}`,
                `機構 ${pending.institutionCode}`,
                `原班別 ${pending.previousStart}–${pending.previousEnd}`,
                `新班別 ${pending.start}–${pending.end}`,
              ].join("\n"),
              requestedSchema: { type: "object", properties: {} },
            }, { relatedRequestId: callId, signal, timeout: Math.min(confirmationTimeout, pending.expiresAt - Date.now()) });
          } catch (error) {
            const timedOut = error instanceof McpError && error.code === ErrorCode.RequestTimeout;
            return notApplied(timedOut ? "confirmation_timeout" : "confirmation_failed", id);
          }
          if (decision.action === "decline") return notApplied("declined", id);
          if (decision.action !== "accept" || signal.aborted) return notApplied("cancelled", id);
          try {
            db.pending(id);
          } catch {
            return notApplied("request_mismatch", id);
          }
          try {
            await runWriter(root, approval, signal);
          } catch {
            // If the process exited after committing, the stored result is authoritative.
          }
          const result = db.result(id);
          return result ? reply({ status: "applied", ...result }) : notApplied("write_rejected", id);
        }
      }
      return reply({ status: "invalid_input" }, true);
    } catch {
      return reply({ status: "diagnostic_failed" }, true);
    }
  });
  await server.connect(new StdioServerTransport());
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [root, ...extra] = process.argv.slice(2);
    if (!root || extra.length) throw Error("invalid_fixture");
    await serveDesktopDiagnostics(root);
  } catch {
    process.stderr.write("BBGU_DIAGNOSTIC_START_FAILED\n");
    process.exitCode = 1;
  }
}
