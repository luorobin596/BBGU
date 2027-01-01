import { spawnSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { ElicitRequestSchema, type ElicitResult } from "@modelcontextprotocol/sdk/types.js";
import { expect, test } from "@playwright/test";
import { CaseStore } from "../src/records/store";

const server = new URL("../dist/mcp/server.js", import.meta.url);
const writer = fileURLToPath(new URL("../dist/cli/settings-write.js", import.meta.url));
const clinic = { name: "虛構甲診所", city: "臺北市", district: "中正區", category: "醫事機構" };
const institutionCode = "DEMO-001";
const shift = { institutionCode, name: "早班", aliases: ["上午", "AM"], startTime: "09:00", endTime: "12:00" };

async function connect(file: string, confirmer?: (message: string) => Promise<ElicitResult>, timeout = 2000) {
  const client = new Client({ name: "settings-test", version: "1.0.0" }, confirmer
    ? { capabilities: { elicitation: { form: {} } } } : undefined);
  if (confirmer) client.setRequestHandler(ElicitRequestSchema, ({ params }) => confirmer(params.message));
  const transport = new StdioClientTransport({
    command: process.execPath, stderr: "pipe", args: ["--input-type=module", "-e",
      `import { serveMcp } from ${JSON.stringify(server.href)};
        await serveMcp(undefined, { file: process.argv[1], confirmationTimeout: Number(process.argv[2]) });`,
      file, String(timeout)],
  });
  let stderr = "";
  transport.stderr?.on("data", chunk => { stderr += chunk.toString(); });
  await client.connect(transport);
  return { client, stderr: () => stderr, call: async (name: string, args: Record<string, unknown>) => {
    const response = await client.callTool({ name: "bbgu_settings_" + name, arguments: args });
    expect(JSON.stringify(response)).not.toMatch(/nonce|cases\.sqlite|BBGU_PRIVATE_SETTINGS_MARKER/);
    return response.structuredContent!;
  } };
}

test("only approved settings survive and can be looked up by alias from a fresh stdio chat", async ({}, info) => {
  const file = info.outputPath("cases.sqlite");
  const approvals: string[] = [];
  const first = await connect(file, async message => {
    approvals.push(message);
    return { action: "accept", content: {} };
  });
  let savedShift: { requestId: unknown };
  try {
    expect((await first.client.listTools()).tools.map(tool => tool.name)).toContain("bbgu_settings_find_institution");
    expect(await first.call("find_institution", { name: "甲" })).toEqual({ status: "not_found" });
    expect(await first.call("find_institution", { name: "甲", institutionCode })).toEqual({ status: "invalid_input" });
    expect(await first.call("propose_shift", shift)).toEqual({ status: "institution_unconfirmed" });
    const proposed = await first.call("propose_institution", { institutionCode, aliases: ["甲"], institution: clinic });
    const request = { requestId: proposed.requestId };
    expect(proposed).toMatchObject({ status: "pending_approval", change: { before: null, after: { name: clinic.name } } });
    expect(await first.call("apply", { ...request, confirmed: true })).toEqual({ status: "invalid_input" });
    expect(await first.call("get_result", request)).toMatchObject({ status: "no_committed_result" });
    expect(await first.call("find_institution", { name: "甲" })).toEqual({ status: "not_found" });
    const forged = spawnSync(process.execPath, [writer, file], {
      input: JSON.stringify({ ...request, nonce: "a".repeat(64) }), encoding: "utf8", timeout: 5000,
    });
    expect(forged.status).toBe(1);
    expect(forged.stderr.trim()).toBe("BBGU_SETTINGS_WRITE_REJECTED");
    expect(await first.call("apply", request)).toMatchObject({ status: "applied", ...request });
    expect(approvals[0]).toMatch(/虛構甲診所.*DEMO-001.*原值 尚無.*新值 .*別名 甲/s);
    expect(await first.call("apply", request)).toMatchObject({ status: "not_applied", code: "request_closed" });
    for (const invalid of [
      { ...shift, startTime: "25:00" }, { ...shift, endTime: shift.startTime },
      { ...shift, password: "BBGU_PRIVATE_SETTINGS_MARKER" },
    ]) expect(await first.call("propose_shift", invalid)).toEqual({ status: "invalid_input" });
    const change = await first.call("propose_shift", shift);
    savedShift = { requestId: change.requestId };
    expect(await first.call("find_shift", { institutionCode, name: "AM" })).toEqual({ status: "not_found" });
    expect(await first.call("apply", savedShift)).toMatchObject({ status: "applied" });
    expect(approvals).toHaveLength(2);
    expect(approvals[1]).toMatch(/新值 早班 09:00–12:00/);
    expect(first.stderr()).toBe("");
  } finally {
    await first.client.close();
  }
  const second = await connect(file);
  try {
    expect(await second.call("find_institution", { name: "甲" })).toMatchObject({
      status: "ok", institution: { ...clinic, code: institutionCode, aliases: ["甲"] },
    });
    for (const name of shift.aliases) {
      expect(await second.call("find_shift", { institutionCode, name })).toMatchObject({
        status: "ok", shift: { name: shift.name, startTime: shift.startTime, endTime: shift.endTime },
      });
    }
    expect(await second.call("get_result", savedShift)).toMatchObject({ status: "applied", ...savedShift });
    const request = await second.call("propose_institution", { institutionCode, aliases: ["未確認"] });
    expect(await second.call("apply", { requestId: request.requestId }))
      .toMatchObject({ status: "not_applied", code: "confirmation_failed" });
    expect(await second.call("find_institution", { name: "未確認" })).toEqual({ status: "not_found" });
  } finally {
    await second.client.close();
  }
});

test("decline, timeout, changed contents and stale values close requests without committing", async ({}, info) => {
  const file = info.outputPath("cases.sqlite");
  const store = new CaseStore(file);
  store.saveInstitution({ ...clinic, code: institutionCode, aliases: [] });
  store.saveInstitutionShift(institutionCode, shift);
  store.close();
  let requestId: unknown;
  let scenario = "decline";
  const sdk = await connect(file, async () => {
    if (scenario === "decline") return { action: "decline" };
    if (scenario === "cancel") return { action: "cancel" };
    if (scenario === "timeout") return new Promise(() => {});
    const db = new DatabaseSync(file);
    try {
      db.function("bbgu_write_v2", () => 1);
      if (scenario === "changed") db.prepare("UPDATE setting_requests SET payload=replace(payload, '10:00', '11:00') WHERE id=?")
        .run(String(requestId));
      else {
        const concurrent = new CaseStore(file);
        try { concurrent.saveInstitutionShift(institutionCode, { ...shift, endTime: "12:30" }); }
        finally { concurrent.close(); }
      }
    } finally {
      db.close();
    }
    return { action: "accept", content: {} };
  }, 250);
  try {
    for (const [kind, code] of [
      ["decline", "declined"], ["cancel", "cancelled"], ["timeout", "confirmation_timeout"],
      ["changed", "write_rejected"], ["stale", "write_rejected"],
    ]) {
      scenario = kind;
      ({ requestId } = await sdk.call("propose_shift", { ...shift, startTime: "10:00" }));
      const request = { requestId };
      expect(await sdk.call("apply", request)).toMatchObject({ status: "not_applied", code });
      expect(await sdk.call("apply", request)).toMatchObject({ status: "not_applied", code: "request_closed" });
      expect(await sdk.call("get_result", request)).toMatchObject({ status: "no_committed_result" });
      expect(await sdk.call("find_shift", { institutionCode, name: "早班" }))
        .toMatchObject({ shift: { startTime: "09:00", endTime: kind === "stale" ? "12:30" : "12:00" } });
    }
    expect(sdk.stderr()).toBe("");
  } finally {
    await sdk.client.close();
  }
});
