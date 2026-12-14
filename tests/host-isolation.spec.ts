import { expect, test } from "@playwright/test";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { run } from "../scripts/check-shared-isolation.mjs";

test("disposable host probes detect a writable control and refuse a consumed fixture", async () => {
  test.skip(process.platform !== "darwin");
  const parent = mkdtempSync("/private/tmp/bbgu-42-");
  try {
    const { fixture } = await run(parent, "prepare");
    const results = await run(parent, "check", fixture);
    expect(Object.keys(results)).toHaveLength(13);
    expect(new Set(Object.values(results))).toEqual(new Set(["allowed"]));
    await expect(run(parent, "check", fixture)).rejects.toThrow();
    expect(await run(parent, "cleanup", fixture)).toEqual({ removed: true });
    expect(existsSync(join(parent, fixture))).toBe(false);
    await expect(run(parent, "cleanup", "../shared")).rejects.toThrow("invalid_fixture");
  } finally { rmSync(parent, { recursive: true, force: true }); }
});

test("cleanup refuses any unexpected entry", async () => {
  test.skip(process.platform !== "darwin");
  const parent = mkdtempSync("/private/tmp/bbgu-42-");
  try {
    const { fixture } = await run(parent, "prepare");
    const unknown = join(parent, fixture, "unrelated");
    writeFileSync(unknown, "keep");
    await expect(run(parent, "cleanup", fixture)).rejects.toThrow("unexpected_entry");
    expect(existsSync(unknown)).toBe(true);
  } finally { rmSync(parent, { recursive: true, force: true }); }
});
