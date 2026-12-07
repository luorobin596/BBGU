import { copyFile, mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { stagePackagePayload } from "./package-preflight.mjs";

const repository = fileURLToPath(new URL("../", import.meta.url));
const pluginName = "bbgu-register-offline";
const fixtureFiles = ["register-mcp.mjs", "register-cli-preload.mjs", "register-page.mjs"];

async function writeJson(file, value) {
  await writeFile(file, JSON.stringify(value, null, 2) + "\n");
}

export async function stageOpenAiOfflineMarketplace(destination, dataDirectory) {
  if (!isAbsolute(dataDirectory)) throw Error("invalid_fixture_path");
  await mkdir(destination);
  // Use a fresh test directory so a mistaken path cannot connect to genuine case data.
  await mkdir(dataDirectory, { mode: 0o700 });
  const data = await realpath(dataDirectory);
  const pluginPath = join(destination, "plugins", pluginName);
  await mkdir(join(destination, "plugins"));
  await stagePackagePayload(pluginPath);
  await mkdir(join(pluginPath, "tests", "fixtures"), { recursive: true });
  for (const name of fixtureFiles) {
    const path = join("tests", "fixtures", name);
    await copyFile(join(repository, path), join(pluginPath, path));
  }
  const manifestPath = join(pluginPath, "plugin.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  await writeJson(manifestPath, {
    ...manifest, name: pluginName,
    description: "以虛構機構、SQLite 和替身頁面驗收 BBGU 設定及登錄預覽。",
  });
  await writeJson(join(pluginPath, "mcp.json"), {
    "$schema": "https://agent-plugins.org/schemas/1.0.0/mcp.schema.json",
    mcpServers: {
      bbgu: {
        type: "stdio", command: process.execPath,
        args: ["${PLUGIN_ROOT}/tests/fixtures/register-mcp.mjs"], cwd: "${PLUGIN_ROOT}",
        env: { BBGU_TEST_DIRECTORY: data, BBGU_TEST_VISIBLE_REGISTER: "1" },
      },
    },
  });
  const marketplace = join(destination, ".agents", "plugins");
  await mkdir(marketplace, { recursive: true });
  await writeJson(join(marketplace, "marketplace.json"), {
    name: "bbgu-register-acceptance",
    interface: { displayName: "BBGU 離線驗收" },
    plugins: [{
      name: pluginName, source: { source: "local", path: "./plugins/" + pluginName },
      policy: { installation: "AVAILABLE", authentication: "ON_INSTALL" }, category: "Productivity",
    }],
  });
  return pluginPath;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [first, second, third, ...extra] = process.argv.slice(2);
  try {
    if (first === "--offline" && second && third && !extra.length) {
      await stageOpenAiOfflineMarketplace(resolve(second), third);
    } else if (first && !first.startsWith("-") && !second) {
      await stagePackagePayload(resolve(first));
    } else {
      process.stderr.write("Usage: node scripts/package-openai.mjs <new-plugin-directory>\n");
      process.stderr.write("       node scripts/package-openai.mjs --offline <new-marketplace-root> <new-absolute-fixture-directory>\n");
      process.exitCode = 2;
    }
  } catch {
    process.stderr.write("BBGU_OPENAI_PACKAGE_FAILED\n");
    process.exitCode = 1;
  }
}
