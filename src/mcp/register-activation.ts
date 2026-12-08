import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

const activation = z.strictObject({ host: z.literal("macos-codex-local-ask-for-approval"), node: z.string() });

export function formalRegisterEnabled({
  platform = process.platform,
  packageRoot = fileURLToPath(new URL("../../", import.meta.url)),
  cacheRoot = join(homedir(), ".codex", "plugins", "cache"),
  node = process.execPath,
} = {}) {
  if (platform !== "darwin") return false;
  try {
    const root = realpathSync(packageRoot);
    const withinCache = relative(realpathSync(cacheRoot), root).split(sep);
    // A source checkout and an offline package cannot opt in by setting an environment variable.
    if (withinCache.length !== 3 || withinCache[0] === ".." || withinCache[1] !== "bbgu") return false;
    const marker = join(root, "register-activation.json");
    const stat = lstatSync(marker);
    if (!stat.isFile() || stat.size > 4096 || stat.uid !== process.getuid?.() || (stat.mode & 0o022) !== 0) return false;
    for (const path of ["dist/mcp/server.js", "dist/cli/register-launch.js", "node_modules"]) {
      const full = join(root, path);
      if (realpathSync(full) !== full) return false;
    }
    for (const path of [root, join(root, "dist"), join(root, "dist/mcp"), join(root, "dist/cli"),
      join(root, "node_modules"), realpathSync(node)]) {
      if ((lstatSync(path).mode & 0o022) !== 0) return false;
    }
    return activation.parse(JSON.parse(readFileSync(marker, "utf8"))).node === realpathSync(node);
  } catch {
    return false;
  }
}
