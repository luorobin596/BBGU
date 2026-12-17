import { expect, test, type TestInfo } from "@playwright/test";
import { createHash } from "node:crypto";
import { checkRuntime } from "../scripts/reviewed-node.mjs";
import { realpathSync, symlinkSync, cpSync, mkdirSync, writeFileSync, readFileSync, chmodSync, statSync, unlinkSync } from "node:fs";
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
  expect(scripts.bbgu).toBeUndefined();
  expect(scripts["update:codex"]).toBe("npm run build && node scripts/update-codex.mjs");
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
  expect(active.build).toBe(run("status").build);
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

test("reviewed runtime rejects missing, altered, writable and redirected binaries", ({}, info) => {
  const dir = info.outputPath("runtime");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const home = realpathSync(dir);
  const node = join(home, "node");
  const digest = createHash("sha256").update("fixture").digest("hex");
  const check = () => checkRuntime(node, home, digest);
  expect(check).toThrow("找不到已驗收的 Node");
  writeFileSync(node, "fixture", { mode: 0o700 });
  expect(check).not.toThrow();
  chmodSync(node, 0o600);
  expect(check).toThrow("執行權限");
  chmodSync(node, 0o777);
  expect(check).toThrow("權限不符");
  chmodSync(node, 0o700);
  writeFileSync(node, "changed");
  expect(check).toThrow("內容已改變");
  unlinkSync(node);
  writeFileSync(join(home, "other"), "fixture", { mode: 0o700 });
  symlinkSync("other", node);
  expect(check).toThrow("權限不符");
});

test("runtime mismatch and host drift have distinct diagnostics", async ({}, info) => {
  const { loc, review } = await setup(info);
  expect(() => verify(loc, review, () => "changed")).toThrow("宿主、系統設定或權限");
  for (const dir of [loc.root, loc.current])
    writeFileSync(join(dir, "register-activation.json"), JSON.stringify({ node: "/other/node" }));
  expect(() => verify(loc, { ...review, payload: payloadHash(loc.root) })).toThrow("Node 路徑");
});

import { inventory } from "../scripts/session-scope.mjs";

test("reuse reviewed guidance only and keep the installation disabled", async ({}, info) => {
  const { loc, review } = await setup(info);
  const path = "skills/register/SKILL.md";
  const base = { payload: review.payload, files: inventory(loc.root), approvedText: {}, reviews: [] };
  const check = () => verify(loc, review, () => review.environment, base);
  writeFileSync(join(loc.root, path), "fixture");
  expect(check).toThrow("市集");
  writeFileSync(join(loc.current, path), "fixture");
  expect(check).toThrow("待核對");
  base.approvedText[path] = [inventory(loc.root)[path]];
  expect(check()).toMatchObject({ enabled: false, scope: { eligible: true } });
  expect(restoreAfterUpdate(check(), loc, check)).toBe(false);
  for (const root of [loc.root, loc.current]) writeFileSync(join(root, "unknown"), "fixture");
  expect(check).toThrow("待核對");
});

test("bind business review to exact release and flag subsequent protocol drift", async ({}, info) => {
  const { loc, review } = await setup(info);
  const base = { payload: review.payload, files: inventory(loc.root), approvedText: {}, reviews: [] };
  const check = () => verify(loc, review, () => review.environment, base);
  function change(path: string) {
    for (const root of [loc.root, loc.current]) {
      writeFileSync(join(root, path), "fixture");
      writeFileSync(join(root, "shared-session-build.json"), JSON.stringify({ version: 2, build: applicationBuild(root) }));
    }
  }
  change("dist/workflows/register.js");
  expect(check).toThrow("待核對");
  base.reviews.push({ build: applicationBuild(loc.root), payload: payloadHash(loc.root),
    environment: review.environment, evidence: "fixture review", result: "unaffected" });
  expect(check().scope.eligible).toBe(true);
  expect(restoreAfterUpdate({ enabled: true, build: review.build }, loc, check)).toBe(true);
  expect(readState(loc.root).build).toBe(applicationBuild(loc.root));
  writeState(loc.root, false);
  change("dist/shared/protocol.js");
  expect(manage("status", () => loc, undefined, check)).toMatchObject({
    verified: false, changes: { "共用通訊與操作": ["dist/shared/protocol.js"] },
  });
});
