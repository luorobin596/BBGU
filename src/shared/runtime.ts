import { watchEntry } from "./ownership.js";
import { hasChromeOwner, recoverChrome } from "./chrome-process.js";
import { applicationBuild } from "./build.js";
import { prepareKeyCleanup } from "./peer.js";
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { formalRegisterEnabled } from "../mcp/register-activation.js";
import { address, type Endpoint } from "./transport.js";

const manifest = z.strictObject({
  host: z.literal("macos-codex-local-ask-for-approval"), version: z.literal(2),
  instance: z.uuid(), build: z.string().regex(/^[a-f0-9]{64}$/),
});

export function privatePath(path: string, directory: boolean) {
  const stat = lstatSync(path);
  if (stat.uid !== process.getuid?.() || (stat.mode & 0o077) !== 0 || realpathSync(path) !== path ||
      !(directory ? stat.isDirectory() : stat.isFile() && stat.nlink === 1)) throw Error("host_unverified");
}

// Separate acceptance from the existing single-connection rollout. Provisioned only
// after testing write isolation from general-purpose host tools.
export function installedEndpoint(): Endpoint | undefined {
  if (!formalRegisterEnabled()) return;
  const root = fileURLToPath(new URL("../../", import.meta.url));
  const marker = join(root, "shared-session-activation.json");
  if (!existsSync(marker)) return;
  privatePath(marker, false);
  const accepted = manifest.parse(JSON.parse(readFileSync(marker, "utf8")));
  const directory = join(homedir(), ".bbgu", "shared");
  privatePath(directory, true);
  if (lstatSync(join(directory, "ipc.key"), { throwIfNoEntry: false })) throw Error("legacy_key");
  if (accepted.build !== applicationBuild(root)) throw Error("host_unverified");
  return { directory, instance: accepted.instance, build: accepted.build };
}

export function claim(config: Endpoint, recover = false) {
  const dir = config.directory;
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  privatePath(dir, true);
  const marker = join(dir, "active");
  const folder = watchEntry(dir, "directory");
  const lockPath = join(dir, "owner.sqlite");
  try { writeFileSync(lockPath, "", { mode: 0o600, flag: "wx" }); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
  privatePath(lockPath, false);
  const lock = new DatabaseSync(lockPath, { timeout: 0 });
  try {
    lock.exec("BEGIN IMMEDIATE");
    const endpoint = process.platform === "win32" ? undefined : watchEntry(address(config), "socket");
    const active = watchEntry(marker, "file");
    if (recover) {
      // Callers reserve the Chrome lock before acquiring this manager lock.
      const clearKeys = prepareKeyCleanup(dir);
      recoverChrome(config);
      if (!folder.check() || !active.check() || (endpoint && !endpoint.check())) throw Error("session_recovery_required");
      clearKeys();
      endpoint?.remove();
      active.remove();
      lock.close();
      return;
    }
    if (hasChromeOwner(config) || active.exists || endpoint?.exists || watchEntry(join(dir, "manager.pub"), "file").exists)
      throw Error("session_recovery_required");
    writeFileSync(marker, "active", { flag: "wx", mode: 0o600 });
    const owned = watchEntry(marker, "file");
    return () => {
      if (!lock.isOpen) return;
      try {
        if (folder.check() && owned.check()) owned.remove();
      } finally { lock.close(); }
    };
  } catch (error) {
    if (lock.isOpen) lock.close();
    throw error;
  }
}
