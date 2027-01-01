import { expect, test } from "@playwright/test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { stageVerifiedMacosRegister } from "../scripts/package-openai.mjs";
import { compareScope, inventory } from "../scripts/session-scope.mjs";
import { applicationBuild } from "../src/shared/build";

test("offline staged payload identifies shared browser and authorization changes against the 4.2 baseline", async ({}, info) => {
  test.skip(process.platform !== "darwin", "macOS payload format");
  await mkdir(info.outputDir, { recursive: true });
  const payload = info.outputPath("payload");
  await stageVerifiedMacosRegister(payload);
  const build = applicationBuild(payload);
  const baseline = JSON.parse(await readFile(new URL("../scripts/session-baseline.json", import.meta.url), "utf8"));
  const current = inventory(payload);
  // The installed dependency tree is deliberately not accessed or copied.
  current["node_modules"] = baseline.files["node_modules"];
  const changes = compareScope(baseline.files, current, baseline.approvedText);
  expect(changes["共用通訊與操作"]).toContain("dist/shared/protocol.js");
  expect(changes["瀏覽器隔離"]).toEqual(expect.arrayContaining([
    "dist/browser/register.js", "dist/browser/cancel.js", "dist/browser/query.js",
  ]));
  expect(changes["業務與授權影響待核對"]).toEqual(expect.arrayContaining([
    "dist/records/migrations.js", "dist/records/settings.js", "dist/mcp/tools/register-launch.js", "dist/cli/removal.js",
  ]));
  expect(changes["瀏覽器隔離"]).not.toContain("dist/browser/session.js");
  expect(changes["共用通訊與操作"]).not.toContain("dist/shared/browser.js");
  await writeFile(info.outputPath("scope.json"), JSON.stringify({ build, changes }, null, 2));
});
