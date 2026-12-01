import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { expect, test } from "@playwright/test";

const bridge = fileURLToPath(new URL("../dist/mcp/diagnostics.js", import.meta.url));
const service = fileURLToPath(new URL("../dist/mcp/diagnostic-service.js", import.meta.url));

test("diagnostic service holds the fixture and enforces independent approval over the stdio bridge", async () => {
  test.skip(process.platform === "win32", "The diagnostic service prototype uses a Unix domain socket.");
  const root = await mkdtemp(join(tmpdir(), "bbgu-ipc-"));
  const socket = join(root, "mcp.sock");
  const operator = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", service, socket, root], {
    stdio: ["pipe", "pipe", "pipe"],
  });
  const stopped = once(operator, "close");
  let operatorOutput = "";
  let serviceErrors = "";
  operator.stdout.setEncoding("utf8").on("data", (chunk) => { operatorOutput += chunk; });
  operator.stderr.setEncoding("utf8").on("data", (chunk) => { serviceErrors += chunk; });

  const client = new Client({ name: "bbgu-test", version: "1.0.0" });
  const transport = new StdioClientTransport({ command: process.execPath, args: [bridge, socket], stderr: "pipe" });
  let bridgeErrors = "";
  transport.stderr?.setEncoding("utf8").on("data", (chunk) => { bridgeErrors += chunk; });
  const protocolErrors: Error[] = [];
  client.onerror = (error) => protocolErrors.push(error);
  const marker = "BBGU_SYNTHETIC_SQLITE_MARKER";
  const query = { name: "bbgu_diagnostic_get_shift", arguments: { institutionCode: "DEMO-001" } };
  const update = {
    name: "bbgu_diagnostic_update_shift",
    arguments: { institutionCode: "DEMO-001", start: "10:00", end: "13:00" },
  };
  const initialShift = { institutionCode: "DEMO-001", start: "09:00", end: "12:00" };
  const read = async () => (await client.callTool(query)).structuredContent;

  try {
    await expect.poll(() => operatorOutput).toContain("BBGU_DIAGNOSTIC_READY");
    await client.connect(transport);
    expect(client.getServerVersion()?.name).toBe("bbgu-offline-diagnostics");
    expect((await client.listTools()).tools.map(({ name }) => name)).toEqual([query.name, update.name]);
    const fixture = (await readdir(root)).find((name) => name.startsWith("bbgu-diagnostics-"));
    expect(fixture).toBeDefined();
    expect((await readFile(join(root, fixture!, "diagnostics.sqlite"))).includes(marker)).toBe(true);
    expect(await read()).toEqual(initialShift);

    for (const args of [
      { ...update.arguments, confirmed: true },
      { ...update.arguments, institutionCode: "OTHER" },
      { ...update.arguments, start: "13:00" },
      { ...update.arguments, end: "24:00" },
      { ...update.arguments, [marker]: true },
    ]) {
      const result = await client.callTool({ ...update, arguments: args });
      expect(result.isError).toBe(true);
      expect(JSON.stringify(result)).not.toContain(marker);
    }
    expect(await read()).toEqual(initialShift);
    const requested = await client.callTool(update);
    expect(requested.structuredContent).toMatchObject({ status: "confirmation_required" });
    const { requestId } = requested.structuredContent as { requestId: string };
    expect(requestId).toMatch(/^[0-9a-f-]{36}$/);
    expect((await client.callTool(update)).structuredContent).toEqual(requested.structuredContent);
    expect((await client.callTool({ ...update, arguments: { ...update.arguments, end: "14:00" } })).isError).toBe(true);
    expect(await read()).toEqual(initialShift);

    operator.stdin.write("approve unrelated-request\n");
    await expect.poll(() => operatorOutput).toContain("BBGU_APPROVAL_REJECTED");
    expect(await read()).toEqual(initialShift);
    expect((await client.callTool(update)).structuredContent).toEqual(requested.structuredContent);
    operator.stdin.write(`approve ${requestId}\n`);
    await expect.poll(() => operatorOutput).toContain(`BBGU_APPROVED ${requestId}`);
    expect(await read()).toEqual(initialShift);
    const otherClient = new Client({ name: "bbgu-other-test", version: "1.0.0" });
    try {
      await otherClient.connect(new StdioClientTransport({ command: process.execPath, args: [bridge, socket] }));
      expect((await otherClient.callTool(update)).isError).toBe(true);
    } finally {
      await otherClient.close();
    }
    expect((await client.callTool(update)).structuredContent).toEqual(update.arguments);
    expect(await read()).toEqual(update.arguments);

    operator.stdin.write(`approve ${requestId}\n`);
    await expect.poll(() => operatorOutput.match(/BBGU_APPROVAL_REJECTED/g)?.length).toBe(2);
    expect((await client.callTool({ ...update, arguments: { ...update.arguments, end: "14:00" } })).structuredContent)
      .toMatchObject({ status: "confirmation_required" });
    expect(await read()).toEqual(update.arguments);
  } finally {
    await client.close();
    operator.stdin.end();
    await stopped;
    await rm(root, { recursive: true, force: true });
  }
  expect(protocolErrors).toEqual([]);
  expect(operatorOutput).not.toContain(marker);
  expect(serviceErrors).toBe("");
  expect(bridgeErrors).toBe("");
});

test("the diagnostic bridge reports an unavailable service without leaking its socket path", async () => {
  test.skip(process.platform === "win32", "The diagnostic service prototype uses a Unix domain socket.");
  const dir = await mkdtemp(join(tmpdir(), "bbgu-ipc-"));
  try {
    const result = spawnSync(process.execPath, [bridge, join(dir, "missing.sock")], { encoding: "utf8", timeout: 5_000 });
    expect(result.status).toBe(1);
    expect(result.stdout).toBe("");
    expect(result.stderr).toBe("BBGU_DIAGNOSTIC_SERVICE_UNAVAILABLE\n");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
