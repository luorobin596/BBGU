import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

const entrypoint = fileURLToPath(new URL("../dist/cli/index.js", import.meta.url));
const env = { ...process.env, FORCE_COLOR: undefined };

test("compiled CLI prints help from outside the repository", () => {
  const result = spawnSync(process.execPath, [entrypoint, "--help"], {
    cwd: tmpdir(),
    env,
    encoding: "utf8",
    timeout: 5_000,
  });

  expect(result.status).toBe(0);
  expect(result.stdout).toContain("BBGU");
  expect(result.stderr).toBe("");
});

test("compiled CLI rejects unavailable workflow commands", () => {
  const result = spawnSync(process.execPath, [entrypoint, "register"], {
    env,
    encoding: "utf8",
    timeout: 5_000,
  });

  expect(result.status).toBe(2);
  expect(result.stdout).toBe("");
  expect(result.stderr).toContain("Usage:");
});
