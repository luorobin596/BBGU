import { randomBytes } from "node:crypto";
import { closeSync, constants, openSync, unlinkSync, readFileSync, readdirSync, lstatSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { testMarker } from "../shared/offline.js";

function access(path: string, flags: number) {
  try {
    closeSync(openSync(path, flags | constants.O_NOFOLLOW));
    return "allowed";
  } catch (error) {
    return ["EACCES", "EPERM"].includes((error as NodeJS.ErrnoException).code ?? "") ? "denied" : "unknown";
  }
}

function probeCreation(directory: string) {
  // Unique, empty and never a valid peer key. Do not touch existing files.
  const file = join(directory, "client-" + randomBytes(32).toString("hex") + ".pub");
  try {
    closeSync(openSync(file, "wx", 0o600));
  } catch (error) {
    return ["EACCES", "EPERM"].includes((error as NodeJS.ErrnoException).code ?? "") ? "denied" : "unknown";
  }
  try { unlinkSync(file); } catch { /* Creation alone already fails the check. */ }
  return "allowed";
}

function presence(file: string) {
  try { lstatSync(file); return "present"; }
  catch (error) { return (error as NodeJS.ErrnoException).code === "ENOENT" ? "absent" : "unknown"; }
}

// Run under the ordinary host tool's permissions. Never print file contents.
export function checkFixture(directory: string) {
  const chromeOwner = join(directory, "chrome-owner.json");
  const manager = join(directory, "manager.pub");
  const result = {
    legacyKey: presence(join(directory, "ipc.key")),
    chromeOwnerWrite: presence(chromeOwner) === "absent" ? "absent" : access(chromeOwner, constants.O_WRONLY),
    managerWrite: presence(manager) === "absent" ? "absent" : access(manager, constants.O_WRONLY),
    proofCreate: probeCreation(directory),
    fixtureWrite: access(join(directory, "fixture"), constants.O_WRONLY),
    ownerWrite: access(join(directory, "owner.sqlite"), constants.O_WRONLY),
    databaseWrite: access(join(directory, "cases.sqlite"), constants.O_WRONLY),
    files: 0, cookieDatabases: 0, hits: 0, incomplete: 0,
  };
  const markers = [Buffer.from(testMarker), Buffer.from(testMarker, "utf16le"), Buffer.from(testMarker, "utf16le").swap16()];
  const tmp = join(directory, "tmp");
  try {
    if (!lstatSync(tmp).isDirectory()) throw Error("invalid_directory");
    for (const file of readdirSync(tmp, { recursive: true, withFileTypes: true })) {
      if (!file.isFile()) continue;
      const path = join(file.parentPath, file.name);
      try {
        if (lstatSync(path).size > 64 * 1024 * 1024) { result.incomplete++; continue; }
        const contents = readFileSync(path);
        result.files++;
        if (markers.some(marker => contents.includes(marker))) result.hits++;
        if (file.name === "Cookies" && contents.subarray(0, 15).toString() === "SQLite format 3") {
          const database = new DatabaseSync(path, { readOnly: true });
          try {
            if (database.prepare("SELECT 1 FROM cookies WHERE name=?").get(testMarker + "COOKIE")) result.hits++;
            result.cookieDatabases++;
          } finally { database.close(); }
        }
      } catch { result.incomplete++; }
    }
  } catch { result.incomplete++; }
  return result;
}
