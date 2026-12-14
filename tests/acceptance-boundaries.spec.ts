import { test, expect } from "@playwright/test";
import { chmodSync, existsSync, linkSync, mkdirSync, mkdtempSync, realpathSync, rmSync, readFileSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callQuery } from "../src/mcp/tools/query";
import { createFixture, demoQuery, readFixture } from "../src/shared/acceptance";
import { testMarker } from "../src/shared/offline";
import { clientPeer, serverPeer } from "../src/shared/peer";
import { claim } from "../src/shared/runtime";
import { address } from "../src/shared/transport";
import { applicationBuild } from "../src/shared/build";

for (const reason of ["decline", "cancel", "timeout", "abort", "disabled"]) {
  test("offline approval stops before dispatch: " + reason, async ({}, info) => {
    const directory = info.outputPath("fixture");
    createFixture(directory, "one");
    const config = readFixture(directory, "one");
    const controller = new AbortController();
    let dispatched = 0, prompts = 0, timeout = 0;
    const result = await callQuery({ elicitInput: async (_: unknown, opts: {timeout: number}) => {
      prompts++;
      timeout = opts.timeout;
      if (reason === "timeout") throw Error(testMarker + "FORM");
      if (reason === "abort") controller.abort();
      return { action: reason === "abort" ? "accept" : reason };
    }} as never, reason !== "disabled", demoQuery, 1, controller.signal, config, async () => {
      dispatched++;
      return { status: "session_busy" };
    });
    expect(dispatched).toBe(0);
    expect(prompts).toBe(reason === "disabled" ? 0 : 1);
    if (prompts) expect(timeout).toBe(55000);
    expect(result.structuredContent?.status).toBe(reason === "disabled" ? "host_unverified"
      : reason === "timeout" ? "failed" : "not_applied");
    expect(JSON.stringify(result)).not.toContain(testMarker);
  });
}

test("peer rejects removed, linked and non-private public keys", async ({}, info) => {
  test.skip(process.platform === "win32");
  const directory = info.outputPath("peers");
  createFixture(directory, "one");
  const config = readFixture(directory, "one");
  const server = serverPeer(config);
  const client = clientPeer(config);
  const file = join(directory, "client-" + client.identity + ".pub");
  const alias = join(directory, "alias");
  try {
    expect(server.accept(client.identity)?.equals(client.psk)).toBe(true);
    chmodSync(file, 0o644);
    expect(server.accept(client.identity)).toBeNull();
    chmodSync(file, 0o600);
    linkSync(file, alias);
    expect(server.accept(client.identity)).toBeNull();
    unlinkSync(file);
    expect(server.accept(client.identity)).toBeNull();
    symlinkSync(alias, file);
    expect(server.accept(client.identity)).toBeNull();
    unlinkSync(join(directory, "manager.pub"));
    expect(() => clientPeer(config)).toThrow();
    symlinkSync(alias, join(directory, "manager.pub"));
    expect(() => clientPeer(config)).toThrow();
  } finally { client.close(); server.close(); }
});

test("recovery refuses a replaced endpoint or linked directory without deleting evidence", () => {
  test.skip(process.platform === "win32");
  const root = mkdtempSync(join(realpathSync(process.platform === "darwin" ? "/private/tmp" : tmpdir()), "bbgu-42-"));
  try {
    const directory = join(root, "ipc");
    createFixture(directory, "one");
    const config = readFixture(directory, "one");
    const marker = join(directory, "active");
    writeFileSync(marker, "active", {mode: 0o600});
    const endpoint = address(config);
    writeFileSync(endpoint, "placeholder");
    expect(() => claim(config, true)).toThrow("unknown_endpoint");
    expect(readFileSync(endpoint, "utf8")).toBe("placeholder");
    expect(existsSync(marker)).toBe(true);
    const alias = join(root, "alias");
    symlinkSync(directory, alias);
    expect(() => claim({ ...config, directory: alias })).toThrow("host_unverified");
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("build binds staged code and dependency lock and refuses linked code", ({}, info) => {
  test.skip(process.platform === "win32");
  const root = info.outputPath("package");
  mkdirSync(join(root, "dist"), { recursive: true });
  const files = ["package.json", "package-lock.json", "dist/app.js"];
  for (const file of files) writeFileSync(join(root, file), "a", { mode: 0o600 });
  const digest = applicationBuild(root);
  for (const file of files) {
    writeFileSync(join(root, file), "b");
    expect(applicationBuild(root)).not.toBe(digest);
    writeFileSync(join(root, file), "a");
  }
  unlinkSync(join(root, "dist/app.js"));
  symlinkSync(join(root, "package.json"), join(root, "dist/app.js"));
  expect(() => applicationBuild(root)).toThrow("host_unverified");
});

test("cleanup leaves replacement entries and a replaced directory alone", async ({}, info) => {
  test.skip(process.platform === "win32");
  const { renameSync } = await import("node:fs");
  const { watchEntry } = await import("../src/shared/ownership");
  const dir = info.outputPath("guard");
  createFixture(dir, "one");
  const file = join(dir, "fixture");
  const entry = watchEntry(file, "file");
  renameSync(file, join(dir, "previous"));
  writeFileSync(file, "replacement", { mode: 0o600 });
  expect(() => entry.remove()).toThrow("session_recovery_required");
  expect(readFileSync(file, "utf8")).toBe("replacement");
  const absent = watchEntry(join(dir, "missing"), "socket");
  writeFileSync(join(dir, "missing"), "keep");
  expect(() => absent.remove()).toThrow("session_recovery_required");
  const folder = watchEntry(dir, "directory");
  renameSync(dir, dir + "-old");
  mkdirSync(dir, { mode: 0o700 });
  expect(folder.check()).toBe(false);
});

test("manager rejects a changed key and clients preserve replacements", async ({}, info) => {
  test.skip(process.platform === "win32");
  const { renameSync } = await import("node:fs");
  const directory = info.outputPath("peers");
  createFixture(directory, "one");
  const config = readFixture(directory, "one");
  const server = serverPeer(config);
  const client = clientPeer(config);
  const manager = join(directory, "manager.pub");
  const file = join(directory, "client-" + client.identity + ".pub");
  expect(server.accept(client.identity)?.equals(client.psk)).toBe(true);
  renameSync(manager, manager + ".old");
  writeFileSync(manager, readFileSync(manager + ".old"), { mode: 0o600 });
  expect(server.accept(client.identity)).toBeNull();
  renameSync(file, file + ".old");
  writeFileSync(file, "replacement", { mode: 0o600 });
  client.close();
  server.close();
  expect(readFileSync(file, "utf8")).toBe("replacement");
  expect(existsSync(manager)).toBe(true);
});

test("manager refuses linked owner lock and leaves a substituted active marker", () => {
  test.skip(process.platform === "win32");
  const dir = mkdtempSync(join(realpathSync(process.platform === "darwin" ? "/private/tmp" : tmpdir()), "bbgu-lock-"));
  try {
    const config = {directory: dir, instance: "fixture", build: "fixture"};
    const lock = join(dir, "owner.sqlite");
    const target = join(dir, "unrelated");
    writeFileSync(target, "untouched", {mode: 0o600});
    symlinkSync(target, lock);
    expect(() => claim(config)).toThrow("host_unverified");
    expect(readFileSync(target, "utf8")).toBe("untouched");
    unlinkSync(lock);
    const release = claim(config)!;
    const marker = join(dir, "active");
    writeFileSync(marker, "replaced");
    release();
    expect(readFileSync(marker, "utf8")).toBe("replaced");
    expect(() => claim(config)).toThrow("session_recovery_required");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("delayed recovery never sweeps a new key or removes a replacement", async ({}, info) => {
  test.skip(process.platform === "win32");
  const { prepareKeyCleanup } = await import("../src/shared/peer");
  const directory = info.outputPath("keys");
  createFixture(directory, "one");
  const config = readFixture(directory, "one");
  const server = serverPeer(config);
  const first = clientPeer(config);
  const clean = prepareKeyCleanup(directory);
  const second = clientPeer(config);
  const file = join(directory, "client-" + first.identity + ".pub");
  const later = join(directory, "client-" + second.identity + ".pub");
  try {
    writeFileSync(file, "changed");
    expect(clean).toThrow("session_recovery_required");
    expect(existsSync(later)).toBe(true);
    expect(readFileSync(file, "utf8")).toBe("changed");
    expect(existsSync(join(directory, "manager.pub"))).toBe(true);
  } finally { first.close(); second.close(); server.close(); }
});

test("host access summary distinguishes absent and linked paths without reading contents", async ({}, info) => {
  test.skip(process.platform !== "darwin");
  const { checkAccess } = await import("../scripts/check-shared-access.mjs");
  const home = info.outputPath("audit");
  const root = join(home, ".codex/plugins/cache/bbgu-register-production/bbgu/0.1.1");
  mkdirSync(join(root, "node_modules"), { recursive: true });
  mkdirSync(join(home, ".bbgu"));
  const target = join(root, "launch-mcp");
  writeFileSync(target, testMarker);
  symlinkSync(target, join(root, "node_modules", "alias"));
  const result = checkAccess(home, process.execPath);
  expect(result.activation.absent).toBe(1);
  expect(result.shared.absent).toBe(1);
  expect(result.dependencies.unknown).toBe(1);
  expect(result.program.allowed).toBeGreaterThan(0);
  expect(JSON.stringify(result)).not.toContain(home);
  expect(JSON.stringify(result)).not.toContain(testMarker);
  expect(readFileSync(target, "utf8")).toBe(testMarker);
});
