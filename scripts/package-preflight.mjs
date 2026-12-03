import { copyFile, mkdir, readdir, readFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const skills = ["register", "case-query", "cancel", "change"];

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
    ...["package.json", "package-lock.json", ...skills.map(skill => join("skills", skill, "SKILL.md")),
      ...outputs.map(file => join("dist", file))].map(file => [file, file]),
  ];
  await mkdir(destination);
  for (const [from, to] of files) {
    const target = join(destination, to);
    await mkdir(dirname(target), { recursive: true });
    await copyFile(join(source, from), target);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.length !== 3) {
    process.stderr.write("Usage: node scripts/package-preflight.mjs <new-directory>\n");
    process.exitCode = 2;
  } else {
    try {
      await stagePackagePayload(process.argv[2]);
    } catch {
      process.stderr.write("BBGU_PACKAGE_PREFLIGHT_FAILED\n");
      process.exitCode = 1;
    }
  }
}
