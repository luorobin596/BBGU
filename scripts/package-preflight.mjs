import { chmod, copyFile, mkdir, readdir, readFile, realpath, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const skills = ["register", "case-query", "cancel", "change"];
const desktopDiagnosticName = "bbgu-safe-output-probe";

export async function stagePackagePayload(destination, source = root) {
  const manifest = JSON.parse(await readFile(join(source, "platforms", "openai", "plugin.json"), "utf8"));
  if (typeof manifest.name !== "string" || !manifest.name.trim() ||
      typeof manifest.version !== "string" || !/^\d+\.\d+\.\d+$/.test(manifest.version) ||
      typeof manifest.description !== "string" || !manifest.description.trim()) {
    throw Error("invalid_openai_manifest");
  }
  const outputs = (await readdir(join(source, "src"), { recursive: true, withFileTypes: true }))
    .filter(file => file.isFile() && file.name.endsWith(".ts") && !file.name.endsWith(".d.ts"))
    .map(file => relative(join(source, "src"), join(file.parentPath, file.name)).replace(/\.ts$/, ".js"));
  const files = [
    ["platforms/openai/plugin.json", "plugin.json"],
    ["platforms/openai/mcp.json", "mcp.json"],
    ...["package.json", "package-lock.json",
      ...skills.map(skill => join("skills", skill, "SKILL.md")),
      "skills/references/institution-resolution.md",
      "skills/references/session-busy.md",
      "skills/register/references/institution-settings.md",
      ...outputs.map(file => join("dist", file))].map(file => [file, file]),
  ];
  await mkdir(destination);
  for (const [from, to] of files) {
    const target = join(destination, to);
    await mkdir(dirname(target), { recursive: true });
    if (from === "package.json") {
      // Keep project-only management commands out of the accepted application build.
      const app = JSON.parse(await readFile(join(source, from), "utf8"));
      for (const name of ["session:enable", "session:disable", "session:status", "bbgu"]) delete app.scripts[name];
      // Preserve the published manifest for the project-only update command.
      if (app.scripts["update:codex"] === "node scripts/reviewed-node.mjs update")
        app.scripts["update:codex"] = "npm run build && node scripts/update-codex.mjs";
      await writeFile(target, JSON.stringify(app, null, 2) + "\n");
    } else await copyFile(join(source, from), target);
  }
  await chmod(join(destination, "dist", "cli", "index.js"), 0o755);
}

export async function stageDesktopDiagnostics(destination, fixture) {
  const fixtureRoot = await realpath(fixture);
  const target = resolve(destination);
  const installRoot = join(await realpath(dirname(target)), basename(target));
  const relativeToFixture = relative(fixtureRoot, installRoot);
  if (!isAbsolute(relativeToFixture) && relativeToFixture !== ".." && !relativeToFixture.startsWith(`..${sep}`)) {
    throw Error("fixture_contains_package");
  }
  await mkdir(installRoot);
  const payload = join(installRoot, "payload");
  await stagePackagePayload(payload);
  await mkdir(join(installRoot, ".codex-plugin"));
  const files = [
    [".codex-plugin/plugin.json", {
      name: desktopDiagnosticName,
      version: "0.2.0",
      description: "BBGU 離線診斷，使用虛構班別驗收桌面逐筆核准及 SQLite 寫入。",
      mcpServers: "./.mcp.json",
    }],
    [".mcp.json", {
      mcpServers: {
        [desktopDiagnosticName]: {
          command: process.execPath,
          args: [join(payload, "dist", "mcp", "desktop-diagnostics.js"), fixtureRoot],
        },
      },
    }],
  ];
  for (const [path, manifest] of files) {
    await writeFile(join(installRoot, path), JSON.stringify(manifest, null, 2) + "\n", { flag: "wx" });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, destination, fixture, ...extra] = process.argv.slice(2);
  if (!command || extra.length || (command === "--desktop-diagnostics" ? !destination || !fixture : destination !== undefined)) {
    process.stderr.write(
      "Usage: node scripts/package-preflight.mjs <new-directory>\n" +
      "       node scripts/package-preflight.mjs --desktop-diagnostics <new-package-directory> <fixture-directory>\n",
    );
    process.exitCode = 2;
  } else {
    try {
      if (command === "--desktop-diagnostics") await stageDesktopDiagnostics(destination, fixture);
      else await stagePackagePayload(command);
    } catch {
      process.stderr.write("BBGU_PACKAGE_PREFLIGHT_FAILED\n");
      process.exitCode = 1;
    }
  }
}
