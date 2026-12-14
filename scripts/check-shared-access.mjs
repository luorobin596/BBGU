// Read-only macOS BBGU host check. Do not execute the installed package or
// inspect file contents. W_OK alone does not establish rename/delete isolation.
import { accessSync, constants, lstatSync, readdirSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export function checkAccess(home, node) {
  const root = join(home, ".codex/plugins/cache/bbgu-register-production/bbgu/0.1.1");
  const shared = join(home, ".bbgu/shared");
  const group = () => ({ denied: 0, allowed: 0, unknown: 0, absent: 0 });
  const result = { parents: group(), program: group(), dependencies: group(),
    runtime: group(), activation: group(), shared: group() };
  const marker = join(root, "shared-session-activation.json");
  function inspect(path, counts, type) {
    try {
      const stat = lstatSync(path, { throwIfNoEntry: false });
      if (!stat) { counts.absent++; return false; }
      if (realpathSync(path) !== path || !(type === "dir" ? stat.isDirectory() :
          type === "socket" ? stat.isSocket() : stat.isFile() && stat.nlink === 1)) {
        counts.unknown++;
        return false;
      }
      try {
        accessSync(path, constants.W_OK);
        counts.allowed++;
      } catch (error) {
        if (["EPERM", "EACCES"].includes(error.code)) counts.denied++;
        else counts.unknown++;
      }
      return true;
    } catch { counts.unknown++; return false; }
  }
  const parents = new Set();
  for (const path of [root, shared, node]) {
    for (let parent = dirname(path); ; parent = dirname(parent)) {
      parents.add(parent);
      if (parent === dirname(parent)) break;
    }
  }
  for (const path of parents) inspect(path, result.parents, "dir");
  inspect(node, result.runtime, "file");
  inspect(marker, result.activation, "file");
  function walk(path, counts) {
    if (!inspect(path, counts, "dir")) return;
    let children;
    try { children = readdirSync(path, { withFileTypes: true }); }
    catch { counts.unknown++; return; }
    for (const child of children) {
      const file = join(path, child.name);
      if (file === marker) continue;
      if (child.isDirectory()) walk(file, file === join(root, "node_modules") ? result.dependencies : counts);
      else inspect(file, counts, "file");
    }
  }
  walk(root, result.program);
  if (inspect(shared, result.shared, "dir")) {
    for (const name of ["manager.pub", "manager.sock", "owner.sqlite", "active", "chrome-owner.json"])
      inspect(join(shared, name), result.shared, name === "manager.sock" ? "socket" : "file");
  }
  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (process.platform !== "darwin") throw Error("macos_only");
  console.log(JSON.stringify(checkAccess(homedir(), process.execPath)));
}
