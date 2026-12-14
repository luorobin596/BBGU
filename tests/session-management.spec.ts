import { expect, test, type TestInfo } from "@playwright/test";
import { cpSync, mkdirSync, writeFileSync, readFileSync, chmodSync, statSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { manage } from "../scripts/session.mjs";
import { accepted, payloadHash, readState, restoreAfterUpdate, verify, writeState } from "../scripts/session-policy.mjs";
import { stageVerifiedMacosRegisterMarketplace } from "../scripts/package-openai.mjs";
import { applicationBuild } from "../src/shared/build";

test.skip(process.platform !== "darwin", "macOS package only");

async function setup(info: TestInfo) {
  const parent = info.outputPath("private");
  mkdirSync(join(parent, "shared"), { recursive: true, mode: 0o700 });
  const source = info.outputPath("market");
  const current = await stageVerifiedMacosRegisterMarketplace(source);
  const root = info.outputPath("installed");
  cpSync(current, root, { recursive: true });
  const loc = { parent, root, source, current, version: accepted.version };
  const review = { ...accepted, build: applicationBuild(root), payload: payloadHash(root) };
  const check = () => verify(loc, review, () => review.environment);
  const run = (action: string, confirm = () => {}) => manage(action, () => loc, confirm, check);
  return { loc, review, check, run };
}

test("management scripts stay out of the installed payload", async ({}, info) => {
  const { loc } = await setup(info);
  const scripts = JSON.parse(readFileSync(join(loc.root, "package.json"), "utf8")).scripts;
  expect(Object.keys(scripts).filter(k => k.startsWith("session:"))).toEqual([]);
  expect(readState(loc.root)).toEqual({ version: 2, enabled: false });
});

test("enable requires confirmation, is idempotent and never modifies the marketplace", async ({}, info) => {
  const { run, loc } = await setup(info);
  expect(() => run("enable", () => { throw Error("cancelled"); })).toThrow("cancelled");
  expect(readState(loc.root).enabled).toBe(false);
  let prompts = 0;
  run("enable", () => { prompts++; });
  const active = readState(loc.root);
  expect(active.build).toBe(accepted.build);
  expect(statSync(join(loc.root, "shared-session-activation.json")).mode & 0o777).toBe(0o600);
  run("enable", () => { prompts++; });
  expect(prompts).toBe(1);
  expect(readState(loc.root)).toEqual(active);
  expect(readState(loc.current).enabled).toBe(false);
  run("disable");
  expect(run("status")).toMatchObject({ verified: true, enabled: false });
});

test("active session, offline mode and changed files block confirmation", async ({}, info) => {
  const { run, loc } = await setup(info);
  for (const file of [join(loc.parent, "acceptance"), join(loc.parent, "shared", "active")]) {
    writeFileSync(file, "");
    expect(() => run("enable")).toThrow();
    unlinkSync(file);
  }
  const lock = new DatabaseSync(join(loc.parent, "chrome-session.sqlite"));
  try {
    lock.exec("BEGIN IMMEDIATE");
    expect(() => run("enable")).toThrow();
  } finally { lock.close(); }
  expect(() => run("enable", () => writeFileSync(join(loc.root, "dist/cli/index.js"), "changed"))).toThrow();
  expect(readState(loc.root).enabled).toBe(false);
});

test("update restores only matching approved builds and respects manual disable", async ({}, info) => {
  const { run, loc, check, review } = await setup(info);
  run("enable");
  const before = check();
  writeState(loc.root, false);
  expect(restoreAfterUpdate(before, loc, check)).toBe(true);
  expect(check().enabled).toBe(true);
  run("disable");
  expect(restoreAfterUpdate(check(), loc, check)).toBe(false);
  expect(restoreAfterUpdate(undefined, loc, check)).toBe(false);
  expect(restoreAfterUpdate({ ...before, build: "old" }, loc, check)).toBe(false);
  expect(() => restoreAfterUpdate(before, loc, () => verify(loc, review, () => "other"))).toThrow();
  chmodSync(join(loc.root, "dist/cli/index.js"), 0o777);
  expect(() => restoreAfterUpdate(before, loc, check)).toThrow();
  expect(readState(loc.root).enabled).toBe(false);
});

test("changing dependencies outside the runtime build prevents restoring state", async ({}, info) => {
  const { loc, check } = await setup(info);
  const before = { ...check(), enabled: true };
  mkdirSync(join(loc.root, "node_modules"));
  writeFileSync(join(loc.root, "node_modules", "unexpected.js"), "changed");
  expect(() => restoreAfterUpdate(before, loc, check)).toThrow();
  expect(readState(loc.root).enabled).toBe(false);
});
