import { createHash } from "node:crypto";
import { lstatSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

// Bind both peers to the exact staged application, including the dependency lock.
export function applicationBuild(root: string) {
  const digest = createHash("sha256");
  function append(file: string) {
    const path = join(root, file);
    const stat = lstatSync(path);
    if (stat.mode & 0o022 || stat.isSymbolicLink()) throw Error("host_unverified");
    if (stat.isDirectory()) {
      for (const child of readdirSync(path).sort()) append(file + "/" + child);
      return;
    }
    if (!stat.isFile()) throw Error("host_unverified");
    digest.update(JSON.stringify([file, stat.size])).update(readFileSync(path));
  }
  for (const file of ["package.json", "package-lock.json", "dist"]) append(file);
  return digest.digest("hex");
}
