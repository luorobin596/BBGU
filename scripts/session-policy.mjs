import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { closeSync, fsyncSync, lstatSync, openSync, readFileSync, readdirSync, realpathSync,
  renameSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { inventory, compareScope } from "./session-scope.mjs";
import { applicationBuild } from "../src/shared/build.ts";

export const codex = "/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex";
export const marketplace = "bbgu-register-production";
export const pluginId = "bbgu@" + marketplace;
const host = "macos-codex-local-ask-for-approval";
const markerName = "shared-session-activation.json";
const sha = data => createHash("sha256").update(data).digest("hex");
const metadata = file => JSON.parse(readFileSync(file, "utf8"));
const requireSafe = (ok, message) => { if (!ok) throw Error(message); };
const command = (program, args) => execFileSync(program, args, {
  encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 15000,
}).trim();

// Release evidence is kept outside the payload and never learned from an update.
export const accepted = Object.freeze(metadata(new URL("./session-42.json", import.meta.url)));

export function checkNode(path, directory, mode) {
  const stat = lstatSync(path);
  requireSafe(stat.uid === process.getuid() && !(stat.mode & 0o022) && realpathSync(path) === path &&
    (directory ? stat.isDirectory() : stat.isFile() && stat.nlink === 1) &&
    (mode === undefined || (stat.mode & 0o777) === mode), "路徑、擁有者或權限不符");
  return stat.mode & 0o777;
}

export function installation() {
  requireSafe(process.platform === "darwin", "僅支援已驗收的 macOS 配置");
  const list = JSON.parse(command(codex, ["plugin", "list", "--marketplace", marketplace, "--json"]));
  const entries = list.installed.filter(e => e.pluginId === pluginId);
  const [entry] = entries;
  requireSafe(entries.length === 1 && entry.installed && entry.enabled &&
    entry.marketplaceSource?.sourceType === "local" && entry.source?.source === "local" &&
    /^\d+\.\d+\.\d+$/.test(entry.version), "無法核對已安裝的本機 BBGU");
  const source = realpathSync(entry.marketplaceSource.source);
  const current = join(source, "plugins", "bbgu");
  const root = join(homedir(), ".codex/plugins/cache", marketplace, "bbgu", entry.version);
  requireSafe(realpathSync(entry.source.path) === current && realpathSync(current) === current &&
    realpathSync(root) === root && current !== root, "市集或安裝位置不符");
  checkNode(root, true);
  return { root, source, current, version: entry.version, parent: join(homedir(), ".bbgu") };
}

export function payloadHash(root) {
  const hash = createHash("sha256");
  for (const name of readdirSync(root, { recursive: true }).sort()) {
    if (name === markerName) continue;
    const path = join(root, name);
    const stat = lstatSync(path);
    requireSafe(stat.uid === process.getuid() && !(stat.mode & 0o022) &&
      (stat.isDirectory() || stat.isFile() && stat.nlink === 1), "安裝內容含不受信任的項目");
    hash.update(JSON.stringify([name, stat.mode & 0o777, stat.isFile() ? stat.size : 0]));
    if (stat.isFile()) hash.update(readFileSync(path));
  }
  return hash.digest("hex");
}

export function environment({ root, source, parent }) {
  const permissions = [];
  const app = "/Applications/ChatGPT.app";
  for (const start of [root, source, process.execPath, codex]) {
    for (let path = start; path !== homedir() && path !== "/Applications" && path !== "/"; path = dirname(path))
      permissions.push(checkNode(path, path !== process.execPath && path !== codex));
  }
  permissions.push(checkNode(homedir(), true), checkNode(parent, true, 0o700),
    checkNode(join(parent, "shared"), true, 0o700));
  const config = join(homedir(), ".codex/config.toml");
  checkNode(config, false);
  const policy = readFileSync(config, "utf8").split(/\r?\n/).filter(line =>
    /^\s*(?:approval_policy|approvals_reviewer|sandbox_mode|profile|permissions|trust_level|writable_roots|network_access)\s*=/.test(line));
  return sha(JSON.stringify({ platform: process.platform, arch: process.arch, os: command("/usr/bin/sw_vers", ["-productVersion"]),
    hostVersion: command("/usr/libexec/PlistBuddy", ["-c", "Print :CFBundleShortVersionString", join(app, "Contents/Info.plist")]),
    node: sha(readFileSync(process.execPath)), codex: sha(readFileSync(codex)), policy, permissions,
    locations: [root, source, process.execPath].map(path => path.replace(homedir(), "~")) }));
}

export function readState(root) {
  const file = join(root, markerName);
  checkNode(file, false, 0o600);
  const state = metadata(file);
  if (state?.version === 2 && state.enabled === false && Object.keys(state).length === 2) return state;
  requireSafe(state?.version === 2 && state.host === host && Object.keys(state).length === 4 &&
    /^[0-9a-f]{64}$/.test(state.build) && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(state.instance),
    "共用設定格式不符");
  return state;
}

export function verify(loc, review = accepted, fingerprint = environment, baseline = undefined) {
  const { root, current, version } = loc;
  const build = applicationBuild(root);
  const manifest = metadata(join(root, "shared-session-build.json"));
  requireSafe(version === review.version && manifest.version === 2 && manifest.build === build, "建置摘要或版本已改變");
  const payload = payloadHash(root);
  requireSafe(payloadHash(current) === payload, "市集、安裝內容或依賴已改變");
  requireSafe(metadata(join(root, "register-activation.json")).node === realpathSync(process.execPath),
    "執行中的 Node 路徑與安裝紀錄不符");
  const hostDigest = fingerprint(loc);
  let scope;
  if (payload !== review.payload || build !== review.build || (review === accepted && hostDigest !== review.environment)) {
    requireSafe(review === accepted || baseline, "市集、安裝內容或依賴已改變");
    baseline ??= metadata(new URL("./session-baseline.json", import.meta.url));
    requireSafe(baseline.payload === review.payload, "缺少相符的 4.2 基準");
    const changes = compareScope(baseline.files, inventory(root), baseline.approvedText);
    const groups = Object.keys(changes);
    const textOnly = build === review.build && groups.length === 1 && groups[0] === "沿用指引";
    const evidence = baseline.reviews.find(item => item.build === build && item.payload === payload &&
      item.environment === hostDigest && item.evidence?.trim() &&
      ["unaffected", "retested"].includes(item.result));
    scope = { changes, eligible: (groups.length === 0 && payload === review.payload && build === review.build) || textOnly || !!evidence, evidence: evidence?.evidence };
  }
  requireSafe(readState(current).enabled === false, "市集副本必須維持停用");
  const environmentChanged = hostDigest !== review.environment && !scope?.evidence;
  if (environmentChanged || scope?.eligible === false) {
    const reasons = [];
    if (environmentChanged) reasons.push("宿主、系統設定或權限已改變");
    if (scope?.eligible === false) reasons.push("封裝差異待核對");
    throw Object.assign(Error(reasons.join("、")), { details: { environmentChanged, changes: scope?.changes } });
  }
  const state = readState(root);
  requireSafe(state.enabled === false || state.build === build, "啟用設定與建置不符");
  return { build, payload, enabled: state.enabled !== false, ...(scope && { scope }) };
}

export function requireIdle(parent) {
  checkNode(parent, true, 0o700);
  const shared = join(parent, "shared");
  checkNode(shared, true, 0o700);
  requireSafe(!lstatSync(join(parent, "acceptance"), { throwIfNoEntry: false }), "請先退出離線驗收");
  requireSafe(readdirSync(shared).every(file => file === "owner.sqlite"), "共用工作階段仍在使用或需要復原");
  const owner = join(shared, "owner.sqlite");
  if (lstatSync(owner, { throwIfNoEntry: false })) checkNode(owner, false, 0o600);
}

export function writeState(root, enabled, build = accepted.build) {
  const file = join(root, markerName);
  checkNode(root, true);
  checkNode(file, false, 0o600);
  const state = enabled ? { host, version: 2, instance: randomUUID(), build }
    : { version: 2, enabled: false };
  const tmp = join(root, ".bbgu-session-" + randomUUID());
  const fd = openSync(tmp, "wx", 0o600);
  try {
    try { writeFileSync(fd, JSON.stringify(state) + "\n"); fsyncSync(fd); }
    finally { closeSync(fd); }
    renameSync(tmp, file);
  } catch (error) { try { unlinkSync(tmp); } catch {} throw error; }
}

// Always install the disabled artifact. Only restore the cache after verification.
export function restoreAfterUpdate(before, after, check = verify, write = writeState) {
  const next = check(after);
  requireSafe(!next.enabled, "新安裝未以停用設定開始");
  if (!before?.enabled || (before.build !== next.build && !next.scope?.eligible)) return false;
  write(after.root, true, next.build);
  return true;
}
