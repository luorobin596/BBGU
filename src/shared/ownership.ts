import { lstatSync, unlinkSync } from "node:fs";

// A recovery can wait several seconds for Chrome. Recheck the original entry
// immediately before cleanup. Host write isolation is still required.
export function watchEntry(path: string, kind: "directory" | "socket" | "file") {
  const stat = () => lstatSync(path, { bigint: true, throwIfNoEntry: false });
  const entry = stat();
  if (entry && (entry.uid !== BigInt(process.getuid?.() ?? -1) ||
      (kind === "directory" ? !entry.isDirectory() :
       kind === "socket" ? !entry.isSocket() || entry.nlink !== 1n :
       !entry.isFile() || entry.nlink !== 1n || (entry.mode & 0o077n) !== 0n)))
    throw Error(kind === "socket" ? "unknown_endpoint" : "host_unverified");
  if (kind === "directory" && !entry) throw Error("host_unverified");
  function check() {
    const now = stat();
    return entry?.dev === now?.dev && entry?.ino === now?.ino &&
      (kind === "directory" ? entry?.mode === now?.mode && entry?.uid === now?.uid :
        entry?.ctimeNs === now?.ctimeNs);
  }
  return {
    exists: !!entry,
    check,
    remove() {
      if (!check() || kind === "directory") throw Error("session_recovery_required");
      if (entry) unlinkSync(path);
    },
  };
}
