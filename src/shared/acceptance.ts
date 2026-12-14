import { randomUUID } from "node:crypto";
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { formalRegisterEnabled } from "../mcp/register-activation.js";
import { applicationBuild } from "./build.js";
import { offlineActive, offlineDirectory } from "./mode.js";
import { privatePath } from "./runtime.js";
import type { Endpoint } from "./transport.js";

const root = fileURLToPath(new URL("../../", import.meta.url));
export const demoQuery = { category: "register", caseNumber: "DEMO-001", forceRefresh: true } as const;
export const demoInput = z.strictObject({
  category: z.literal("register"), caseNumber: z.literal("DEMO-001"), forceRefresh: z.literal(true).optional(),
});
export function verifiedBuild() {
  if (!formalRegisterEnabled()) throw Error("host_unverified");
  const build = applicationBuild(root);
  const metadata = JSON.parse(readFileSync(join(root, "shared-session-build.json"), "utf8"));
  if (metadata.version !== 2 || metadata.build !== build) throw Error("host_unverified");
  return build;
}

export function createFixture(directory: string, build: string) {
  if (offlineActive(directory)) throw Error("already_active");
  mkdirSync(dirname(directory), { recursive: true, mode: 0o700 });
  const staging = mkdtempSync(directory + "-");
  try {
    privatePath(staging, true);
    mkdirSync(join(staging, "tmp"), { mode: 0o700 });
    for (const file of ["owner.sqlite", "cases.sqlite"])
      writeFileSync(join(staging, file), "", { mode: 0o600, flag: "wx" });
    writeFileSync(join(staging, "fixture"), JSON.stringify({ version: 2, build, instance: randomUUID() }),
      { mode: 0o600, flag: "wx" });
    renameSync(staging, directory);
  } catch (error) { rmSync(staging, { recursive: true, force: true }); throw error; }
}

export function readFixture(directory: string, build: string): Endpoint {
  privatePath(directory, true);
  privatePath(join(directory, "tmp"), true);
  if (offlineActive(join(directory, "ipc.key"))) throw Error("legacy_key");
  const fixture = join(directory, "fixture");
  privatePath(fixture, false);
  const { instance } = z.strictObject({ version: z.literal(2), build: z.literal(build), instance: z.uuid() })
    .parse(JSON.parse(readFileSync(fixture, "utf8")));
  for (const file of ["owner.sqlite", "cases.sqlite"]) privatePath(join(directory, file), false);
  const active = join(directory, "active");
  if (lstatSync(active, { throwIfNoEntry: false })) privatePath(active, false);
  return { directory, instance, build: "offline-" + build };
}

export function currentFixture() {
  return offlineActive() ? readFixture(offlineDirectory, verifiedBuild()) : undefined;
}

export function sameFixture(expected?: Endpoint) {
  const current = currentFixture();
  return current?.build === expected?.build && current?.instance === expected?.instance;
}
