import { test, expect } from "@playwright/test";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { applicationBuild } from "../src/shared/build";

test("packaged access check is inert and shares the protected CLI gate", async () => {
  test.skip(process.platform !== "darwin" || process.getuid?.() === 0);
  test.setTimeout(60_000);
  const { stageVerifiedMacosRegister } = await import("../scripts/package-openai.mjs");
  const home = mkdtempSync("/private/tmp/bbgu-gate-");
  const parent = join(home, ".bbgu");
  const shared = join(parent, "shared");
  const root = join(home, ".codex/plugins/cache/local/bbgu/0.1.1");
  const marker = join(root, "shared-session-activation.json");
  const run = (...args: string[]) => spawnSync(process.execPath, [join(root, "dist/cli/index.js"), ...args],
    { env: { HOME: home }, encoding: "utf8", input: "", timeout: 5000 });
  const check = () => run("session-access-check");
  try {
    mkdirSync(join(root, ".."), { recursive: true });
    await stageVerifiedMacosRegister(root);
    cpSync("node_modules", join(root, "node_modules"), { recursive: true });
    const disabled = readFileSync(marker, "utf8");
    expect(JSON.parse(disabled)).toEqual({ version: 2, enabled: false });
    expect(run("session-status").stdout.trim()).toBe("single_connection");
    expect(check().status).toBe(1);
    expect(existsSync(shared)).toBe(false);
    mkdirSync(shared, { recursive: true, mode: 0o700 });
    expect(JSON.parse(check().stdout)).toEqual({ shared: "disabled", caller: "allowed" });
    expect(readdirSync(shared)).toEqual([]);
    chmodSync(shared, 0o500);
    expect(JSON.parse(check().stdout)).toEqual({ shared: "disabled", caller: "denied" });
    // Only the temporary package has a synthetic enrolled configuration.
    writeFileSync(marker, JSON.stringify({ host: "macos-codex-local-ask-for-approval", version: 2,
      instance: randomUUID(), build: applicationBuild(root) }));
    expect(check().status).toBe(1);
    const input = join(home, "empty.json");
    writeFileSync(input, "{}");
    for (const args of [["session-status"], ["session-recover", "--confirmed-closed"],
      ...["register", "case-query", "cancel", "change"].map(command => [command, "--input", input])]) {
      const result = run(...args);
      expect(result.status).toBe(1);
      expect(result.stderr.trim()).toBe("session_access_denied");
      expect(result.stdout).toBe("");
    }
    expect(readdirSync(shared)).toEqual([]);
    expect(existsSync(join(home, "Library/Application Support/BBGU"))).toBe(false);
    chmodSync(shared, 0o700);
    writeFileSync(marker, disabled);
    chmodSync(parent, 0o755);
    expect(check().status).toBe(1);
    chmodSync(parent, 0o700);
    renameSync(marker, marker + ".old");
    symlinkSync(marker + ".old", marker);
    expect(check().status).toBe(1);
    expect(run("session-status").status).toBe(1);
  } finally { rmSync(home, { recursive: true, force: true }); }
});
