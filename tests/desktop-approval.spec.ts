import { execFileSync, spawnSync } from "node:child_process";
import { mkdir, readFile, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { ElicitRequestSchema, ErrorCode, McpError, type ElicitResult } from "@modelcontextprotocol/sdk/types.js";
import { expect, test, type TestInfo } from "@playwright/test";
import { stageDesktopDiagnostics } from "../scripts/package-preflight.mjs";

const server = new URL("../dist/mcp/desktop-diagnostics.js", import.meta.url);
const cli = fileURLToPath(new URL("../dist/cli/diagnostic-write.js", import.meta.url));
const institution = { institutionCode: "DEMO-001" };
const newShift = { ...institution, start: "10:00", end: "13:00" };

async function connect(root: string, confirm: (message: string) => Promise<ElicitResult>, timeout?: number) {
  const client = new Client({ name: "desktop-approval-test", version: "1.0.0" }, {
    capabilities: { elicitation: { form: {} } },
  });
  const args = timeout === undefined ? [fileURLToPath(server), root] : [
    "--input-type=module", "-e",
    `import { serveDesktopDiagnostics } from ${JSON.stringify(server.href)};
    await serveDesktopDiagnostics(process.argv[1], Number(process.argv[2]));`, root, String(timeout),
  ];
  const transport = new StdioClientTransport({ command: process.execPath, args, stderr: "pipe" });
  let stderr = "";
  transport.stderr?.on("data", chunk => { stderr += chunk.toString(); });
  client.setRequestHandler(ElicitRequestSchema, ({ params }) => confirm(params.message));
  await client.connect(transport);
  const call = async (name: string, args: Record<string, unknown>) => {
    const result = await client.callTool({ name: `bbgu_diagnostic_${name}`, arguments: args });
    expect(JSON.stringify(result)).not.toMatch(/BBGU_SYNTHETIC_SQLITE_MARKER|fixture\.sqlite|claimHash/);
    return result.structuredContent as Record<string, unknown>;
  };
  return { client, call, stderr: () => stderr };
}

async function fixture(info: TestInfo) {
  await mkdir(info.outputDir, { recursive: true });
  const root = info.outputPath("虛構班別 fixture");
  execFileSync(process.execPath, [cli, "--init", root]);
  return root;
}

test("stdio requires a separate approval for every change and reads the committed shift after restart", async ({}, info) => {
  const root = await fixture(info);
  const messages: string[] = [];
  const sdk = await connect(root, async message => {
    messages.push(message);
    return messages.length === 1 ? { action: "accept", content: {} } : { action: "decline" };
  });
  let applied!: { requestId: unknown };
  try {
    expect((await sdk.client.listTools()).tools).toHaveLength(4);
    expect(await sdk.call("get_shift", institution)).toMatchObject({ start: "09:00", end: "12:00" });
    const { requestId, status } = await sdk.call("propose_shift", newShift);
    applied = { requestId };
    expect(status).toBe("pending_approval");
    expect(await sdk.call("get_result", applied)).toMatchObject({ status: "no_committed_result" });
    expect(await sdk.call("apply_shift", { ...applied, confirmed: true })).toMatchObject({ status: "invalid_input" });
    expect(await sdk.call("get_shift", institution)).toMatchObject({ start: "09:00", end: "12:00" });
    expect(await sdk.call("apply_shift", applied)).toMatchObject({ status: "applied", requestId, ...newShift });
    expect(messages[0]).toContain(String(requestId));
    expect(messages[0]).toMatch(/DEMO-001.*09:00–12:00.*10:00–13:00/s);
    const second = await sdk.call("propose_shift", { ...newShift, start: "11:00" });
    expect(await sdk.call("apply_shift", { requestId: second.requestId })).toMatchObject({ status: "not_applied", code: "declined" });
    expect(await sdk.call("get_result", { requestId: second.requestId })).toMatchObject({ status: "no_committed_result" });
    expect(await sdk.call("apply_shift", applied)).toMatchObject({ status: "not_applied", code: "request_closed" });
    expect(messages).toHaveLength(2);
    expect(sdk.stderr()).toBe("");
  } finally {
    await sdk.client.close();
  }
  const reopened = await connect(root, async () => { throw Error("unexpected confirmation"); });
  try {
    expect(await reopened.call("get_result", applied)).toMatchObject({ status: "applied", ...applied, ...newShift, revision: 1 });
    expect(await reopened.call("get_shift", institution)).toMatchObject(newShift);
  } finally {
    await reopened.client.close();
  }
});

test("a form timeout closes the same request across a stdio restart", async ({}, info) => {
  const root = await fixture(info);
  const sdk = await connect(root, async () => new Promise(() => {}), 250);
  let requestId: unknown;
  try {
    ({ requestId } = await sdk.call("propose_shift", newShift));
    expect(await sdk.call("apply_shift", { requestId })).toMatchObject({ status: "not_applied", code: "confirmation_timeout" });
  } finally {
    await sdk.client.close();
  }
  let prompts = 0;
  const reopened = await connect(root, async () => {
    prompts += 1;
    return { action: "accept", content: {} };
  });
  try {
    expect(await reopened.call("apply_shift", { requestId })).toMatchObject({ status: "not_applied", code: "request_closed" });
    expect(await reopened.call("get_result", { requestId })).toMatchObject({ status: "no_committed_result" });
    expect(await reopened.call("get_shift", institution)).toMatchObject({ start: "09:00", end: "12:00" });
    expect(prompts).toBe(0);
  } finally {
    await reopened.client.close();
  }
});

test("changed inbox content and an altered revision cannot commit", async ({}, info) => {
  const root = await fixture(info);
  let requestId: unknown;
  let scenario: "inbox" | "revision" | "cancel" | "error" | "rollback" = "inbox";
  const sdk = await connect(root, async () => {
    if (scenario === "cancel") return { action: "cancel" };
    if (scenario === "error") throw new McpError(ErrorCode.InternalError, "BBGU_SYNTHETIC_SQLITE_MARKER");
    if (scenario === "inbox") {
      const path = join(root, "inbox", `${requestId}.json`);
      const pending = JSON.parse(await readFile(path, "utf8"));
      await writeFile(path, JSON.stringify({ ...pending, start: "10:30" }));
    } else {
      const db = new DatabaseSync(join(root, "fixture.sqlite"));
      try {
        db.exec(scenario === "revision" ? "UPDATE shift SET revision = revision + 1" : `
          CREATE TRIGGER reject_result BEFORE UPDATE OF appliedRevision ON request
          BEGIN SELECT RAISE(ABORT, 'BBGU_SYNTHETIC_SQLITE_MARKER'); END;
        `);
      } finally {
        db.close();
      }
    }
    return { action: "accept", content: {} };
  });
  try {
    for (const [kind, code] of [
      ["inbox", "request_mismatch"], ["revision", "write_rejected"], ["cancel", "cancelled"],
      ["error", "confirmation_failed"], ["rollback", "write_rejected"],
    ] as const) {
      scenario = kind;
      ({ requestId } = await sdk.call("propose_shift", newShift));
      expect(await sdk.call("apply_shift", { requestId })).toMatchObject({ status: "not_applied", code });
      expect(await sdk.call("apply_shift", { requestId })).toMatchObject({ status: "not_applied", code: "request_closed" });
      expect(await sdk.call("get_result", { requestId })).toMatchObject({ status: "no_committed_result" });
      expect(await sdk.call("get_shift", institution)).toMatchObject({ start: "09:00", end: "12:00" });
    }
    expect(sdk.stderr()).toBe("");
  } finally {
    await sdk.client.close();
  }
});

test("the staged desktop Plugin launches the packaged MCP and fixed CLI from outside the package", async ({}, info) => {
  const root = await fixture(info);
  const bundle = info.outputPath("測試 plugin");
  await stageDesktopDiagnostics(bundle, root);
  await symlink(fileURLToPath(new URL("../node_modules", import.meta.url)), join(bundle, "payload", "node_modules"), "junction");
  const manifest = JSON.parse(await readFile(join(bundle, ".codex-plugin", "plugin.json"), "utf8"));
  const config = JSON.parse(await readFile(join(bundle, manifest.mcpServers), "utf8"));
  const entry = config.mcpServers[manifest.name];
  const transport = new StdioClientTransport({ ...entry, cwd: info.outputDir, stderr: "pipe" });
  const client = new Client({ name: "desktop-package-test", version: "1.0.0" }, {
    capabilities: { elicitation: { form: {} } },
  });
  client.setRequestHandler(ElicitRequestSchema, async () => ({ action: "accept", content: {} }));
  try {
    await client.connect(transport);
    const proposed = await client.callTool({ name: "bbgu_diagnostic_propose_shift", arguments: newShift });
    const requestId = proposed.structuredContent?.requestId;
    expect(requestId).toEqual(expect.any(String));
    const noApproval = spawnSync(entry.command, [join(bundle, "payload", "dist", "cli", "diagnostic-write.js"), "--apply", root], {
      input: JSON.stringify({ requestId, confirmed: true }), encoding: "utf8", timeout: 5000,
    });
    expect(noApproval.status).toBe(1);
    expect(noApproval.stderr.trim()).toBe("BBGU_DIAGNOSTIC_WRITE_REJECTED");
    expect(await client.callTool({ name: "bbgu_diagnostic_apply_shift", arguments: { requestId } })).toMatchObject({
      structuredContent: { status: "applied", ...newShift, requestId },
    });
  } finally {
    await client.close();
  }
});
