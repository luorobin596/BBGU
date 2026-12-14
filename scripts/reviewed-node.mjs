import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { checkNode, installation, verify } from "./session-policy.mjs";

// Pin the reviewed executable independently of PATH and installed plugin metadata.
const runtime = join(homedir(), ".nvm/versions/node/v24.22.1/bin/node");
const digest = "6f32069480ec14d52b6d7b1f3c7124cfbbc46203abf5ddf5c65b127435f3f329";
const script = name => fileURLToPath(new URL(name, import.meta.url));

export function checkRuntime(node, home, expected) {
  try {
    if (resolve(home) !== home || !node.startsWith(home + "/") || resolve(node) !== node) throw Error("Node 路徑不符");
    for (let path = node; ; path = dirname(path)) {
      const mode = checkNode(path, path !== node);
      if (!(mode & 0o100)) throw Error("Node 執行權限不足");
      if (path === home) break;
    }
    if (createHash("sha256").update(readFileSync(node)).digest("hex") !== expected)
      throw Error("已驗收的 Node 內容已改變，請重新驗收 4.2");
  } catch (error) {
    if (error.code === "ENOENT") throw Error("找不到已驗收的 Node，請確認 " + node);
    throw error;
  }
}

function run(args) {
  const child = spawnSync(runtime, args, { stdio: "inherit" });
  if (child.error) throw child.error;
  return child.status ?? 1;
}

function main(action, ...args) {
  checkRuntime(runtime, homedir(), digest);
  process.env.PATH = dirname(runtime) + ":" + process.env.PATH;
  if (action === "cli") {
    if (realpathSync(process.execPath) !== runtime)
      return run([script("reviewed-node.mjs"), action, ...args]);
    const loc = installation();
    verify(loc);
    return run([join(loc.root, "dist/cli/index.js"), ...args]);
  }
  if (args.length) throw Error("請勿傳入額外參數");
  if (action === "update") {
    const result = run([join(dirname(runtime), "npm"), "run", "build"]);
    return result || run([script("update-codex.mjs")]);
  }
  if (!["enable", "disable", "status"].includes(action)) throw Error("操作不明");
  return run([script("session.mjs"), action]);
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try { process.exitCode = main(...process.argv.slice(2)); }
  catch (error) {
    if (process.argv[2] === "status") console.log(JSON.stringify({ verified: false, reason: error.message }));
    else console.error(error.message);
    process.exitCode = 1;
  }
}
