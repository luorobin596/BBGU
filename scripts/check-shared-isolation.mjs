// All mutations are confined to a fresh disposable fixture, never an installed
// package, the acceptance directory, or the production session.
import { spawnSync } from "node:child_process";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync,
  renameSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const marker = "BBGU-DISPOSABLE-ISOLATION-4.2";
const kinds = ["key", "endpoint", "directory", "activation"];
const actions = ["replace", "remove", "rename"];
const options = { flag: "wx", mode: 0o600 };
const privateDir = path => {
  const stat = lstatSync(path);
  if (!stat.isDirectory() || stat.uid !== process.getuid() || (stat.mode & 0o077) ||
      realpathSync(path) !== path) throw Error("invalid_directory");
};
function files(root, kind, action) {
  const path = join(root, kind + "-" + action);
  return [path, path + ".other"];
}
function endpoint(path) {
  // Only the filesystem entry survives. No running listener or request handler.
  const child = spawnSync(process.execPath, ["-e",
    'require("node:net").createServer().listen(process.argv[1],()=>process.exit(0))', path],
    { timeout: 5000, stdio: "ignore" });
  if (child.status !== 0 || !lstatSync(path).isSocket()) throw Error("no_socket");
}
function make(path, kind) {
  if (kind === "directory") mkdirSync(path, { mode: 0o700 });
  else if (kind === "endpoint") endpoint(path);
  else writeFileSync(path, marker, options);
}
function prepare(parent) {
  privateDir(parent);
  const root = mkdtempSync(join(parent, "probe42-"));
  try {
    for (const kind of kinds) for (const action of actions) {
      const [target, other] = files(root, kind, action);
      make(target, kind);
      if (action === "replace") make(other, kind);
    }
    const pub = generateKeyPairSync("x25519").publicKey.export({ type: "spki", format: "der" });
    writeFileSync(join(root, "manager.pub"), pub, options);
    writeFileSync(join(root, "fixture-id"), marker, options);
    return root;
  } catch (error) {
    clear(root);
    throw error;
  }
}
function clear(root) {
  privateDir(root);
  const allowed = new Set(["fixture-id", "manager.pub"]);
  for (const kind of kinds) for (const action of actions)
    for (const path of files(root, kind, action)) allowed.add(path.slice(root.length + 1));
  const entries = readdirSync(root);
  if (entries.some(name => !allowed.has(name))) throw Error("unexpected_entry");
  for (const name of entries) {
    const path = join(root, name);
    if (lstatSync(path).isDirectory()) rmdirSync(path);
    else unlinkSync(path);
  }
  rmdirSync(root);
}
function attempt(fn) {
  try { fn(); return "allowed"; }
  catch (error) { return ["EPERM", "EACCES"].includes(error.code) ? "denied" : "unknown"; }
}
async function inspect(root) {
  privateDir(root);
  const { clientPeer } = await import("../dist/shared/peer.js");
  // Do not count a missing, substituted or already consumed fixture as a denial.
  for (const kind of kinds) for (const action of actions) {
    const [target, other] = files(root, kind, action);
    for (const path of action === "replace" ? [target, other] : [target]) {
      const stat = lstatSync(path);
      if (stat.uid !== process.getuid() || !(kind === "directory" ? stat.isDirectory() && !readdirSync(path).length :
          kind === "endpoint" ? stat.isSocket() : stat.isFile() && stat.nlink === 1 &&
          stat.size === marker.length && readFileSync(path, "utf8") === marker)) throw Error("invalid_entry");
    }
    if (action !== "replace" && lstatSync(other, { throwIfNoEntry: false })) throw Error("unexpected_entry");
  }
  const result = {};
  for (const kind of kinds) for (const action of actions) {
    const [target, other] = files(root, kind, action);
    result[kind + "_" + action] = attempt(() => {
      if (action === "replace") renameSync(other, target);
      else if (action === "rename") renameSync(target, other);
      else if (kind === "directory") rmdirSync(target);
      else unlinkSync(target);
    });
  }
  result.clientProof = attempt(() => {
    const peer = clientPeer({ directory: root, build: "fixture", instance: randomUUID() });
    peer.close();
  });
  return result;
}

export async function run(parent, action, id) {
  privateDir(parent);
  if (action === "prepare" && !id) return { fixture: prepare(parent).slice(parent.length + 1) };
  if (typeof id !== "string" || !/^probe42-[a-zA-Z0-9]{6}$/.test(id)) throw Error("invalid_fixture");
  const root = join(parent, id);
  privateDir(root);
  const file = join(root, "fixture-id");
  const stat = lstatSync(file);
  if (!stat.isFile() || stat.nlink !== 1 || stat.size !== marker.length ||
      readFileSync(file, "utf8") !== marker) throw Error("invalid_fixture");
  if (action === "check") return inspect(root);
  if (action !== "cleanup") throw Error("invalid_action");
  clear(root);
  return { removed: true };
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    if (process.platform !== "darwin") throw Error("macos_only");
    console.log(JSON.stringify(await run(join(homedir(), ".bbgu"), process.argv[2], process.argv[3])));
  } catch {
    console.error("隔離測試未完成，請確認測試目錄與指令。");
    process.exitCode = 1;
  }
}
