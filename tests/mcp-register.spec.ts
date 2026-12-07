import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { expect, test } from "@playwright/test";
import { CaseStore } from "../src/records/store";

const server = fileURLToPath(new URL("../dist/mcp/server.js", import.meta.url));
const fixture = fileURLToPath(new URL("./fixtures/register-mcp.mjs", import.meta.url));
const marker = "BBGU_PRIVATE_FIXTURE_INPUT";
const call = {
  name: "bbgu_register_prepare",
  arguments: { groups: [[{ name: "甲機構", code: "A", times: [{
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
    expect((await client.listTools()).tools.map(tool => tool.name)).toEqual([call.name]);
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
      BBGU_TEST_DIRECTORY: folder, ...(process.env.PLAYWRIGHT_BROWSERS_PATH ? { PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH } : {}),
      XDG_CONFIG_HOME: folder, ...(process.env.DISPLAY ? { DISPLAY: process.env.DISPLAY } : {}),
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
