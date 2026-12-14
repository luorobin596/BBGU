import { expect, test, type TestInfo } from "@playwright/test";
import { channel } from "node:diagnostics_channel";
import { EventEmitter } from "node:events";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hasChromeOwner, recoverChrome, trackChrome } from "../src/shared/chrome-process.js";
import { checkFixture } from "../src/cli/acceptance-check.js";

const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const profile = join(tmpdir(), "playwright_chromiumdev_profile-Abc123");
function fixture(info: TestInfo) {
  const directory = info.outputPath("private");
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  return { directory, instance: randomUUID(), build: "a".repeat(64) };
}

async function launch(info: TestInfo) {
  const config = fixture(info);
  const child = await trackChrome(config, async flag => {
    const child = Object.assign(new EventEmitter(), { pid: 12345, spawnfile: chrome,
      spawnargs: [chrome, "--remote-debugging-pipe", flag, "--user-data-dir=" + profile] });
    channel("child_process").publish({ process: child });
    child.emit("spawn");
    return child;
  }, async () => { throw Error("unexpected_close"); });
  const line = process.getuid!() + " 1 " + child.spawnargs.join(" ");
  return { config, child, line };
}

test("only receipt metadata survives disconnect until actual exit", async ({}, info) => {
  const { config, child } = await launch(info);
  const file = join(config.directory, "chrome-owner.json");
  expect(statSync(file).mode & 0o777).toBe(0o600);
  expect(readFileSync(file, "utf8")).not.toContain(profile);
  expect(checkFixture(config.directory).chromeOwnerWrite).toBe("allowed");
  child.emit("disconnect");
  expect(hasChromeOwner(config)).toBe(true);
  child.emit("exit");
  expect(hasChromeOwner(config)).toBe(false);
});

test("verified orphan gets one terminate and receipt remains until exit", async ({}, info) => {
  const { config, line } = await launch(info);
  const signals: number[] = [];
  let waits = 0;
  recoverChrome(config, { read: () => waits < 2 ? line : undefined,
    terminate: pid => signals.push(pid), wait: () => { waits++; } });
  expect(signals).toEqual([12345]);
  expect(waits).toBe(2);
  expect(hasChromeOwner(config)).toBe(false);
});

test("never signal mismatched, live-parent or substituted process", async ({}, info) => {
  const { config, line } = await launch(info);
  const signals: number[] = [];
  for (const other of [line.replace(" 1 ", " 91 "), line.replace(/^\d+/, "99999999"),
    line.replace(chrome, "/other/Chrome"), line.replace("Abc123", "xyz"),
    line.replace("--bbgu-session=", "--other="), line + " --type=renderer",
    line.replace("--remote-debugging-pipe", "")]) {
    for (const reads of [[other], [line, other]]) {
      expect(() => recoverChrome(config, { read: () => reads.shift(),
        terminate: pid => signals.push(pid), wait: () => {} })).toThrow("chrome_unverified");
    }
  }
  const gone = { read: () => undefined, terminate: (pid: number) => signals.push(pid), wait: () => {} };
  expect(() => recoverChrome({ ...config, instance: randomUUID() }, gone)).toThrow("chrome_unverified");
  expect(hasChromeOwner(config)).toBe(true);
  recoverChrome(config, gone);
  expect(signals).toEqual([]);
  expect(hasChromeOwner(config)).toBe(false);
});

test("timeout retains receipt and never escalates", async ({}, info) => {
  const { config, line } = await launch(info);
  const signals: number[] = [];
  expect(() => recoverChrome(config, { read: () => line,
    terminate: pid => signals.push(pid), wait: () => {} })).toThrow("chrome_exit_timeout");
  expect(signals).toEqual([12345]);
  expect(hasChromeOwner(config)).toBe(true);
});

test("untracked launch closes its own session", async ({}, info) => {
  let closed = false;
  await expect(trackChrome(fixture(info), async () => ({}), async () => { closed = true; }))
    .rejects.toThrow("chrome_unverified");
  expect(closed).toBe(true);
});
