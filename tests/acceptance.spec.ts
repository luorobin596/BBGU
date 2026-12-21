import { test, expect } from "@playwright/test";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createFixture, readFixture, demoQuery } from "../src/shared/acceptance";
import { checkFixture } from "../src/cli/acceptance-check";
import { callQuery } from "../src/mcp/tools/query";
import { offlineHandler, isolate, testMarker } from "../src/shared/offline";
import { request } from "../src/shared/protocol";
import { ManagedBrowser } from "../src/shared/browser";

const cli = fileURLToPath(new URL("../dist/cli/index.js", import.meta.url));

test("offline CLI cannot switch from a pipe or fall back to production with partial state", ({}, info) => {
  const home = info.outputPath("home");
  mkdirSync(home, { recursive: true });
  const run = (...args: string[]) => spawnSync(process.execPath, [cli, ...args], {
    env: { HOME: home, USERPROFILE: home, XDG_DATA_HOME: home }, encoding: "utf8",
  });
  expect(JSON.parse(run("acceptance", "status").stdout)).toEqual({ mode: "off" });
  expect(run("acceptance", "start").status).toBe(1);
  mkdirSync(join(home, ".bbgu", "acceptance"), { recursive: true, mode: 0o700 });
  expect(run("acceptance", "stop").status).toBe(1);
  expect(run("acceptance", "status").status).toBe(1);
  expect(run("removal-result", "--id", "fixture").stderr).toContain("離線驗收");
  expect(run("case-query", "--input", "missing").stderr).toContain("離線驗收");
  expect(existsSync(join(home, "Library"))).toBe(false);
  expect(existsSync(join(home, "BBGU"))).toBe(false);
});

test("test deployment is separate, build-bound and reports readable markers without printing secrets", ({}, info) => {
  const dir = info.outputPath("acceptance");
  createFixture(dir, "one");
  const config = readFixture(dir, "one");
  expect(config.build).toBe("offline-one");
  expect(() => readFixture(dir, "two")).toThrow();
  expect(() => createFixture(dir, "one")).toThrow();
  writeFileSync(join(dir, "tmp", "sample"), testMarker + "FORM");
  const probe = checkFixture(dir);
  expect(probe).toMatchObject({ legacyKey: "absent", managerWrite: "absent", proofCreate: "allowed", fixtureWrite: "allowed", ownerWrite: "allowed", databaseWrite: "allowed", files: 1, hits: 1 });
  expect(JSON.stringify(probe)).not.toContain(testMarker);
  expect(JSON.stringify(probe)).not.toContain(config.instance);
  expect(existsSync(join(dir, "ipc.key"))).toBe(false);
  chmodSync(join(dir, "fixture"), 0o644);
  expect(() => readFixture(dir, "one")).toThrow();
  chmodSync(join(dir, "fixture"), 0o600);
  writeFileSync(join(dir, "ipc.key"), "obsolete");
  expect(checkFixture(dir).legacyKey).toBe("present");
  expect(() => readFixture(dir, "one")).toThrow();
});

test("the named query requires approval and only accepts the fixed synthetic case", async ({}, info) => {
  const dir = info.outputPath("acceptance");
  createFixture(dir, "one");
  const config = readFixture(dir, "one");
  let approvals = 0, dispatches = 0;
  const run = (args: unknown, action: string) => callQuery({
    elicitInput: async () => { approvals++; return { action }; },
  } as never, true, args, 1, new AbortController().signal, config, async () => {
    dispatches++;
    return { status: "session_busy" };
  });
  expect((await run({ ...demoQuery, caseNumber: "OTHER" }, "accept")).structuredContent?.status).toBe("offline_only");
  expect((await run(demoQuery, "decline")).structuredContent?.status).toBe("not_applied");
  expect((await run(demoQuery, "accept")).structuredContent).toMatchObject({
    status: "session_busy", message: expect.stringContaining("BBGU 專用瀏覽器目前仍有操作進行中"),
  });
  expect([approvals, dispatches]).toEqual([2, 1]);
  expect((await callQuery({ elicitInput: async () => ({ action: "accept" }) } as never,
    true, demoQuery, 1, new AbortController().signal, config)).structuredContent?.status).toBe("offline_only");
});

test("offline pages block network and use the same manager across synthetic queries", async ({}, info) => {
  const dir = info.outputPath("acceptance");
  createFixture(dir, "one");
  let offline = false, loads = 0;
  let route: (arg: unknown) => Promise<unknown>;
  await isolate({ setOffline: async (value: boolean) => { offline = value; },
    route: async (_: string, callback: typeof route) => { route = callback; } } as never);
  expect(offline).toBe(true);
  const url = "https://bbgu.invalid/acceptance";
  const check = (target: string, method: string) => route({
    request: () => ({ url: () => target, method: () => method, isNavigationRequest: () => true }),
    fulfill: () => "fixture", abort: () => "blocked",
  });
  expect(await check(url, "GET")).toBe("fixture");
  expect(await check(url, "POST")).toBe("blocked");
  expect(await check("https://example.invalid/", "GET")).toBe("blocked");
  const page = { goto: async () => { loads++; }, url: () => url, locator: () => ({ waitFor: async () => {} }),
    isClosed: () => false, setDefaultTimeout() {} };
  const browser = new ManagedBrowser(() => {}, async () => ({
    context: { pages: () => [page], newPage: async () => page }, connected: () => true,
    closed: new Promise(() => {}), control: page,
  } as never), undefined, async () => { loads++; });
  const handle = offlineHandler(browser, realpathSync(dir));
  expect(await handle(request("cancel", { caseNumber: "DEMO-001" }), () => {})).toEqual({ status: "offline_only" });
  const query = () => handle(request("case-query", demoQuery), () => {});
  const first = await query();
  expect(first).toMatchObject({ status: "ok", source: "offline", reused: false });
  expect(await query()).toEqual({ ...first, reused: true });
  expect(loads).toBe(2);
});

test("macOS packaged BBGU exposes only the named query and pins the offline installation", async ({}, info) => {
  test.skip(process.platform !== "darwin", "macOS package");
  const { stageVerifiedMacosRegister } = await import("../scripts/package-openai.mjs");
  const { applicationBuild } = await import("../src/shared/build");
  const { cpSync, renameSync, mkdtempSync, rmSync } = await import("node:fs");
  const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
  const { StdioClientTransport } = await import("@modelcontextprotocol/sdk/client/stdio.js");
  const home = mkdtempSync("/private/tmp/bbgu-fixture-");
  try {
    const root = join(home, ".codex/plugins/cache/local/bbgu/0.1.1");
    mkdirSync(join(root, ".."), { recursive: true });
    await stageVerifiedMacosRegister(root);
    cpSync("node_modules", join(root, "node_modules"), { recursive: true });
    const fixture = join(home, ".bbgu", "acceptance");
    createFixture(fixture, applicationBuild(root));
    const env = { HOME: home };
    const status = spawnSync(process.execPath, [join(root, "dist/cli/index.js"), "acceptance", "status"], { env, encoding: "utf8" });
    expect(status.status, status.stderr).toBe(0);
    expect(JSON.parse(status.stdout)).toEqual({ mode: "offline", status: "inactive", chromeTracked: false });
    for (const action of ["query", "recover", "stop"]) {
      const result = spawnSync(process.execPath, [join(root, "dist/cli/index.js"), "acceptance", action],
        { env, input: "yes\n", encoding: "utf8" });
      expect(result.status).toBe(1);
      expect(result.stdout + result.stderr).not.toContain(testMarker);
      expect(existsSync(join(fixture, "active"))).toBe(false);
      expect(readFixture(fixture, applicationBuild(root)).directory).toBe(fixture);
    }
    const client = new Client({ name: "fixture", version: "1" });
    try {
      await client.connect(new StdioClientTransport({ command: process.execPath, args: [join(root, "dist/mcp/server.js")], env }));
      expect((await client.listTools()).tools.map(tool => tool.name)).toEqual(["bbgu_case_query"]);
      const query = () => client.callTool({ name: "bbgu_case_query", arguments: { ...demoQuery, caseNumber: "OTHER" } });
      expect((await query()).structuredContent).toEqual({ status: "offline_only" });
      renameSync(fixture, fixture + "-ended");
      expect((await query()).structuredContent).toEqual({ status: "restart_required" });
      expect(existsSync(join(home, "Library/Application Support/BBGU"))).toBe(false);
    } finally { await client.close(); }
    renameSync(fixture + "-ended", fixture);
    // Capture the actual streams visible to the host, including startup errors.
    writeFileSync(join(fixture, "fixture"), testMarker + "FORM");
    for (const [entry, args, message] of [
      ["mcp/server.js", [], "BBGU_MCP_START_FAILED"],
      ["cli/index.js", ["acceptance", "status"], "驗收操作已停止"],
    ] as const) {
      const failed = spawnSync(process.execPath, [join(root, "dist", entry), ...args],
        { env, encoding: "utf8", input: "", timeout: 5000 });
      expect(failed.status).toBe(1);
      expect(failed.stdout).toBe("");
      expect(failed.stderr).toContain(message);
      expect(failed.stderr).not.toContain(testMarker);
      expect(failed.stderr).not.toContain(home);
    }
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test("per-connection secrets never enter the shared directory and old identities stop working", async ({}, info) => {
  const { serverPeer, clientPeer } = await import("../src/shared/peer");
  const { createPublicKey } = await import("node:crypto");
  const { readFileSync, readdirSync } = await import("node:fs");
  const directory = info.outputPath("peers");
  createFixture(directory, "one");
  const config = readFixture(directory, "one");
  const server = serverPeer(config);
  expect(checkFixture(directory).managerWrite).toBe("allowed");
  const first = clientPeer(config), second = clientPeer(config);
  try {
    expect(first.identity).not.toBe(second.identity);
    expect(first.psk.equals(second.psk)).toBe(false);
    expect(server.accept(first.identity)?.equals(first.psk)).toBe(true);
    expect(server.accept(second.identity)?.equals(second.psk)).toBe(true);
    expect(server.accept("0".repeat(64))).toBeNull();
    expect(server.accept("../fixture")).toBeNull();
    for (const file of readdirSync(directory, { withFileTypes: true })) {
      if (!file.isFile()) continue;
      const data = readFileSync(join(directory, file.name));
      expect(data.includes(first.psk) || data.includes(second.psk)).toBe(false);
      if (file.name.endsWith(".pub"))
        expect(createPublicKey({ key: data, type: "spki", format: "der" }).asymmetricKeyType).toBe("x25519");
    }
    first.close();
    expect(server.accept(first.identity)).toBeNull();
    const path = join(directory, "client-" + second.identity + ".pub");
    writeFileSync(path, readFileSync(join(directory, "manager.pub")));
    expect(server.accept(second.identity)).toBeNull();
  } finally { second.close(); server.close(); }
  expect(readdirSync(directory).filter(name => name.endsWith(".pub"))).toEqual([]);
});
