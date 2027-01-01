import { chmod, copyFile, lstat, mkdir, readFile, readdir, realpath, rename, rm, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { isAbsolute, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { stagePackagePayload } from "./package-preflight.mjs";

const repository = fileURLToPath(new URL("../", import.meta.url));
const pluginName = "bbgu-register-offline";
const fixtureFiles = ["register-mcp.mjs", "register-cli-preload.mjs", "register-page.mjs", "shared-register-page.mjs"];

async function writeJson(file, value) {
  await writeFile(file, JSON.stringify(value, null, 2) + "\n");
}

// Codex may normalize package JavaScript permissions when copying the plugin.
// Normalize only staged dependency code before either copy is installed.
export async function normalizeStagedDependencyCode(root) {
  if (await realpath(root) !== root) throw Error("invalid_dependency_root");
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isFile() || !/\.[cm]?js$/.test(entry.name)) continue;
    const path = join(entry.parentPath, entry.name);
    const stat = await lstat(path);
    if (stat.uid !== process.getuid() || await realpath(path) !== path || !stat.isFile()) throw Error("invalid_dependency_file");
    if ((stat.mode & 0o777) !== 0o600) continue;
    const temporary = join(entry.parentPath, ".bbgu-mode-" + randomUUID());
    let created = false;
    try {
      await writeFile(temporary, await readFile(path), { flag: "wx", mode: 0o644 });
      created = true;
      await chmod(temporary, 0o644);
      await rename(temporary, path);
    } finally { if (created) await rm(temporary, { force: true }); }
  }
}

async function writeMarketplace(destination, name, displayName, plugin) {
  const marketplace = join(destination, ".agents", "plugins");
  await mkdir(marketplace, { recursive: true });
  await writeJson(join(marketplace, "marketplace.json"), {
    name, interface: { displayName },
    plugins: [{
      name: plugin, source: { source: "local", path: "./plugins/" + plugin },
      policy: { installation: "AVAILABLE", authentication: "ON_INSTALL" }, category: "Productivity",
    }],
  });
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
    ...manifest, name: pluginName, extensions: undefined,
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
  await writeMarketplace(destination, "bbgu-register-acceptance", "BBGU 離線驗收", pluginName);
  return pluginPath;
}

export async function stageVerifiedMacosRegister(destination) {
  if (process.platform !== "darwin") throw Error("invalid_register_host");
  await stagePackagePayload(destination);
  const { applicationBuild } = await import("../dist/shared/build.js");
  await writeJson(join(destination, "shared-session-build.json"), { version: 2, build: applicationBuild(destination) });
  await writeFile(join(destination, "shared-session-activation.json"),
    JSON.stringify({ version: 2, enabled: false }) + "\n", { flag: "wx", mode: 0o600 });
  const node = await realpath(process.execPath);
  // The portable manifest requires a bare command or a path inside the plugin.
  const shellNode = "'" + node.replaceAll("'", "'\\''") + "'";
  await writeFile(join(destination, "launch-mcp"),
    "#!/bin/sh\nexec " + shellNode + ' "${0%/*}/dist/mcp/server.js"\n', { flag: "wx", mode: 0o755 });
  const configPath = join(destination, "mcp.json");
  const config = JSON.parse(await readFile(configPath, "utf8"));
  config.mcpServers.bbgu.command = "./launch-mcp";
  config.mcpServers.bbgu.args = [];
  await writeJson(configPath, config);
  await writeFile(join(destination, "register-activation.json"), JSON.stringify({
    host: "macos-codex-local-ask-for-approval", node,
  }) + "\n", { flag: "wx", mode: 0o600 });
}

export async function stageVerifiedMacosRegisterMarketplace(destination) {
  if (process.platform !== "darwin") throw Error("invalid_register_host");
  await mkdir(destination);
  await mkdir(join(destination, "plugins"));
  const name = "bbgu";
  const plugin = join(destination, "plugins", name);
  await stageVerifiedMacosRegister(plugin);
  const file = join(plugin, "plugin.json");
  const manifest = JSON.parse(await readFile(file, "utf8"));
  await writeJson(file, {
    ...manifest,
    description: "在已驗收的 macOS Codex 本機環境準備 BBGU 支援登錄至人工預覽。",
  });
  await writeMarketplace(destination, "bbgu-register-production", "BBGU", name);
  await copyFile(join(repository, "platforms", "openai", "INSTALL-macOS.md"), join(destination, "INSTALL.md"));
  return plugin;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [first, second, third, ...extra] = process.argv.slice(2);
  try {
    if (first === "--offline" && second && third && !extra.length) {
      await stageOpenAiOfflineMarketplace(resolve(second), third);
    } else if (first === "--verified-macos-register" && second && !third) {
      await stageVerifiedMacosRegister(resolve(second));
    } else if (first === "--verified-macos-register-marketplace" && second && !third) {
      await stageVerifiedMacosRegisterMarketplace(resolve(second));
    } else if (first && !first.startsWith("-") && !second) {
      await stagePackagePayload(resolve(first));
    } else {
      process.stderr.write("Usage: node scripts/package-openai.mjs <new-plugin-directory>\n");
      process.stderr.write("       node scripts/package-openai.mjs --offline <new-marketplace-root> <new-absolute-fixture-directory>\n");
      process.stderr.write("       node scripts/package-openai.mjs --verified-macos-register <new-plugin-directory>\n");
      process.stderr.write("       node scripts/package-openai.mjs --verified-macos-register-marketplace <new-marketplace-root>\n");
      process.exitCode = 2;
    }
  } catch {
    process.stderr.write("BBGU_OPENAI_PACKAGE_FAILED\n");
    process.exitCode = 1;
  }
}
