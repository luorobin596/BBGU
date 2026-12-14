import { lstatSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const offlineDirectory = join(homedir(), ".bbgu", "acceptance");

// A partial installation or an unreadable directory must never select production.
export function offlineActive(directory = offlineDirectory) {
  try { lstatSync(directory); return true; }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw Error("offline_unverified");
  }
}

export function requireProduction() {
  if (offlineActive()) throw Error("offline_only");
}
