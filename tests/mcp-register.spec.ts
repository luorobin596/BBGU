import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { ElicitRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { expect, test } from "@playwright/test";
import { CaseStore } from "../src/records/store";

const server = fileURLToPath(new URL("../dist/mcp/server.js", import.meta.url));
const fixture = fileURLToPath(new URL("./fixtures/register-mcp.mjs", import.meta.url));
const marker = "BBGU_PRIVATE_FIXTURE_INPUT";
const browserEnv = Object.fromEntries(
  ["PLAYWRIGHT_BROWSERS_PATH", "DISPLAY", "BBGU_TEST_CHROMIUM_EXECUTABLE"].flatMap(name => {
    const value = process.env[name];
    return value ? [[name, value]] : [];
  }),
);
const call = {
  name: "bbgu_register_prepare",
  arguments: { groups: [[{ name: "甲機構", code: "A", city: "臺北市", district: "中正區", kind: "medical", times: [{
    startDate: "2027-12-03", endDate: "2027-12-03", startTime: "1730", endTime: "2130",
  }] }]] },
};

test("the standard stdio entry lists Register and blocks site use on an unverified host", async () => {
  const client = new Client({ name: "register-host-test", version: "1.0.0" });
  const transport = new StdioClientTransport({ command: process.execPath, args: [server], stderr: "pipe" });
  let stderr = "";
  const errors: unknown[] = [];
  transport.stderr?.on("data", (chunk: Buffer) => { stderr += chunk.toString(); });
  client.onerror = error => errors.push(error);
  try {
    await client.connect(transport);
    expect((await client.listTools()).tools.map(tool => tool.name)).toContain(call.name);
    for (const args of [
      { ...call.arguments, url: marker },
      { ...call.arguments, confirmed: true },
      { groups: [[{ name: marker, times: [{ date: "2027-02-30", shift: "早班" }] }]] },
    ]) {
      const rejected = await client.callTool({ ...call, arguments: args });
      expect(rejected).toMatchObject({ isError: true, structuredContent: { status: "invalid_input" } });
      expect(JSON.stringify(rejected)).not.toContain(marker);
    }
    expect(await client.callTool(call)).toMatchObject({ isError: true, structuredContent: { status: "host_unverified" } });
    expect(errors).toEqual([]);
    expect(stderr).toBe("");
  } finally {
    await client.close();
  }
});

test("stdio Register keeps raw workflow errors out of tool replies and diagnostics", async () => {
  const client = new Client({ name: "register-error-test", version: "1.0.0" });
  const source = `
    import { serveMcp } from ${JSON.stringify(new URL("../dist/mcp/server.js", import.meta.url).href)};
    await serveMcp({
      async prepare() { throw Error(${JSON.stringify(marker)}); },
      async close() {},
    });
  `;
  const transport = new StdioClientTransport({
    command: process.execPath, args: ["--input-type=module", "-e", source], stderr: "pipe",
  });
  let stderr = "";
  const errors: unknown[] = [];
  transport.stderr?.on("data", (chunk: Buffer) => { stderr += chunk.toString(); });
  client.onerror = error => errors.push(error);
  try {
    await client.connect(transport);
    const result = await client.callTool(call);
    expect(result).toMatchObject({ isError: true, structuredContent: { status: "failed" } });
    expect(result.structuredContent).toEqual({ status: "failed" });
    expect(JSON.stringify(result)).not.toContain(marker);
    expect(errors).toEqual([]);
    expect(stderr).toBe("");
  } finally {
    await client.close();
  }
});

test("offline stdio Register shares the CLI preview workflow, keeps the browser and suppresses details", async ({}, info) => {
  const folder = info.outputPath("register");
  await mkdir(folder, { recursive: true });
  const client = new Client({ name: "register-preview-test", version: "1.0.0" });
  const transport = new StdioClientTransport({
    command: process.execPath, args: [fixture], env: {
      BBGU_TEST_DIRECTORY: folder, XDG_CONFIG_HOME: folder, ...browserEnv,
    }, stderr: "pipe",
  });
  const errors: unknown[] = [];
  let stderr = "";
  transport.stderr?.on("data", (chunk: Buffer) => { stderr += chunk.toString(); });
  client.onerror = error => errors.push(error);
  try {
    await client.connect(transport);
    const result = await client.callTool(call);
    const summary = result.structuredContent;
    expect(summary).toMatchObject({ status: "ready_for_review", localId: expect.stringMatching(/^[0-9a-f-]{36}$/) });
    expect(Object.keys(summary!)).toEqual(["status", "localId", "groups"]);
    expect(JSON.stringify(result)).not.toMatch(/甲機構|1730|euservice/);
    const localId = summary!.localId as string;
    const store = new CaseStore(join(folder, "cases.sqlite"));
    try {
      expect(store.read(localId)?.state).toBe("ready_for_review");
      expect(await client.callTool(call)).toMatchObject({ structuredContent: { status: "pending_verification", localId } });
      expect(store.read(localId)?.state).toBe("ready_for_review");
    } finally {
      store.close();
    }
    expect(errors).toEqual([]);
    expect(stderr).toBe("");
  } finally {
    await client.close();
  }
});

test("offline stdio Register looks up an unknown institution, saves settings and reuses them in a second session", async ({}, info) => {
  const folder = info.outputPath("first-use");
  await mkdir(folder, { recursive: true });
  const messages: string[] = [];
  async function connect() {
    const client = new Client({ name: "register-first-use", version: "1.0.0" }, {
      capabilities: { elicitation: { form: {} } },
    });
    client.setRequestHandler(ElicitRequestSchema, async ({ params }) => {
      messages.push(params.message);
      return { action: "accept", content: {} };
    });
    const transport = new StdioClientTransport({
      command: process.execPath, args: [fixture], stderr: "pipe",
      env: { BBGU_TEST_DIRECTORY: folder, XDG_CONFIG_HOME: folder, ...browserEnv },
    });
    await client.connect(transport);
    return { client, call: async (name: string, args: Record<string, unknown>) =>
      (await client.callTool({ name: "bbgu_" + name, arguments: args })).structuredContent! };
  }
  const first = await connect();
  try {
    expect(await first.call("settings_find_institution", { name: "小甲" })).toEqual({ status: "not_found" });
    const location = { name: "甲機構", city: "臺北市", district: "中正區" };
    const lookup = await first.call("register_lookup_institution", { ...location, kind: "medical", keyword: "甲機" });
    expect(lookup).toEqual({ status: "ok", code: "A" });
    const institutionCode = lookup.code;
    const institution = await first.call("settings_propose_institution", {
      institutionCode, aliases: ["小甲"], institution: { ...location, category: "醫事機構" },
    });
    expect(await first.call("settings_apply", { requestId: institution.requestId })).toMatchObject({ status: "applied" });
    const shift = await first.call("settings_propose_shift", {
      institutionCode, name: "晚班", aliases: ["PM"], startTime: "17:30", endTime: "21:30",
    });
    expect(await first.call("settings_apply", { requestId: shift.requestId })).toMatchObject({ status: "applied" });
    expect(await first.call("register_prepare", { groups: [[{ name: "小甲", times: [{ date: "2027-12-03", shift: "晚班" }] }]] }))
      .toMatchObject({ status: "ready_for_review" });
  } finally {
    await first.client.close();
  }
  const second = await connect();
  try {
    expect(await second.call("settings_find_institution", { name: "小甲" })).toMatchObject({
      status: "ok", institution: { code: "A", name: "甲機構" },
    });
    expect(await second.call("settings_find_shift", { institutionCode: "A", name: "PM" })).toMatchObject({
      status: "ok", shift: { startTime: "17:30", endTime: "21:30" },
    });
    const preview = await second.call("register_prepare", {
      groups: [[{ name: "小甲", times: [{ date: "2027-12-05", shift: "PM" }] }]],
    });
    expect(preview).toMatchObject({ status: "ready_for_review" });
    const store = new CaseStore(join(folder, "cases.sqlite"));
    try {
      expect(store.read(String(preview.localId))?.prefill).toMatchObject([{
        institutionCode: "A", startAt: "2027-12-05T17:30", endAt: "2027-12-05T21:30",
        location: { name: "甲機構", city: "臺北市", district: "中正區", kind: "medical", source: "user" },
      }]);
    } finally {
      store.close();
    }
    expect(messages).toHaveLength(2);
  } finally {
    await second.client.close();
  }
});
