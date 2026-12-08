import { spawnSync } from "node:child_process";
import { chmod, cp, mkdir, readFile, realpath, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { ElicitRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { expect, test } from "@playwright/test";
import { stageOpenAiOfflineMarketplace, stageVerifiedMacosRegisterMarketplace } from "../scripts/package-openai.mjs";
import { formalRegisterEnabled } from "../src/mcp/register-activation";

test("the offline marketplace's portable manifest starts stdio and saves only approved synthetic settings", async ({}, info) => {
  await mkdir(info.outputDir, { recursive: true });
  const marketplace = info.outputPath("local marketplace");
  const data = info.outputPath("fixture data");
  const plugin = await stageOpenAiOfflineMarketplace(marketplace, data);
  await symlink(fileURLToPath(new URL("../node_modules", import.meta.url)), join(plugin, "node_modules"), "junction");
  const catalog = JSON.parse(await readFile(join(marketplace, ".agents", "plugins", "marketplace.json"), "utf8"));
  expect(join(marketplace, catalog.plugins[0].source.path)).toBe(plugin);
  const manifest = JSON.parse(await readFile(join(plugin, "plugin.json"), "utf8"));
  expect(manifest.name).toBe(catalog.plugins[0].name);
  const config = JSON.parse(await readFile(join(plugin, "mcp.json"), "utf8"));
  const server = config.mcpServers.bbgu;
  const expand = (path: string) => path.replace("${PLUGIN_ROOT}", plugin);
  const client = new Client({ name: "openai-package-test", version: "1.0.0" }, {
    capabilities: { elicitation: { form: {} } },
  });
  const confirmations: string[] = [];
  client.setRequestHandler(ElicitRequestSchema, async ({ params }) => {
    confirmations.push(params.message);
    return { action: "accept", content: {} };
  });
  const transport = new StdioClientTransport({
    command: server.command, args: server.args.map(expand), cwd: expand(server.cwd), env: server.env, stderr: "pipe",
  });
  let stderr = "";
  transport.stderr?.on("data", chunk => { stderr += chunk.toString(); });
  try {
    await client.connect(transport);
    expect((await client.listTools()).tools.map(tool => tool.name)).toEqual(expect.arrayContaining([
      "bbgu_register_prepare", "bbgu_register_lookup_institution", "bbgu_settings_find_institution",
    ]));
    const proposed = await client.callTool({ name: "bbgu_settings_propose_institution", arguments: {
      institutionCode: "A", aliases: ["小甲"],
      institution: { name: "甲機構", city: "臺北市", district: "中正區", category: "醫事機構" },
    } });
    const query = { name: "bbgu_settings_find_institution", arguments: { name: "小甲" } };
    expect(await client.callTool(query)).toMatchObject({ structuredContent: { status: "not_found" } });
    expect(await client.callTool({ name: "bbgu_settings_apply", arguments: { requestId: proposed.structuredContent?.requestId } }))
      .toMatchObject({ structuredContent: { status: "applied" } });
    expect(await client.callTool(query)).toMatchObject({ structuredContent: { status: "ok", institution: { code: "A" } } });
    expect(confirmations).toHaveLength(1);
    expect(stderr).toBe("");
  } finally {
    await client.close();
  }
});

test("the verified macOS deployment resolves only the installed protected entry", async ({}, info) => {
  const cacheRoot = info.outputPath("cache");
  const installed = join(cacheRoot, "bbgu-register-production", "bbgu", "0.1.1");
  const marketplace = info.outputPath("staged-market");
  const staged = join(marketplace, "plugins", "bbgu");
  await mkdir(join(cacheRoot, "bbgu-register-production", "bbgu"), { recursive: true });
  const node = await realpath(process.execPath);
  if (process.platform === "darwin") {
    expect(await stageVerifiedMacosRegisterMarketplace(marketplace)).toBe(staged);
    const catalog = JSON.parse(await readFile(join(marketplace, ".agents/plugins/marketplace.json"), "utf8"));
    expect(catalog.plugins).toEqual([expect.objectContaining({
      name: "bbgu", source: { source: "local", path: "./plugins/bbgu" },
      policy: { installation: "AVAILABLE", authentication: "ON_INSTALL" },
    })]);
    const manifest = JSON.parse(await readFile(join(staged, "plugin.json"), "utf8"));
    expect(manifest).toMatchObject({ name: "bbgu", extensions: { "com.openai": { interface: { displayName: "BBGU" } } } });
    const app = JSON.parse(await readFile(join(staged, "package.json"), "utf8"));
    const config = JSON.parse(await readFile(join(staged, "mcp.json"), "utf8"));
    expect(config.mcpServers.bbgu).toMatchObject({
      type: "stdio", command: "./launch-mcp", args: [], cwd: "${PLUGIN_ROOT}",
    });
    const client = new Client({ name: "uninstalled-package-test", version: "1.0.0" });
    await symlink(fileURLToPath(new URL("../node_modules", import.meta.url)), join(staged, "node_modules"), "junction");
    expect(app.bin).toEqual({ bbgu: "dist/cli/index.js" });
    expect(spawnSync(join(staged, app.bin.bbgu), ["--help"], { encoding: "utf8" }))
      .toMatchObject({ status: 0, stdout: expect.stringContaining("BBGU\nUsage: bbgu") });
    const alias = info.outputPath("linked plugin");
    await symlink(staged, alias, "junction");
    try {
      await client.connect(new StdioClientTransport({
        command: join(alias, config.mcpServers.bbgu.command), args: config.mcpServers.bbgu.args,
        cwd: alias, env: { PATH: "/usr/bin:/bin" }, stderr: "pipe",
      }));
      expect((await client.listTools()).tools.map(tool => tool.name)).toContain("bbgu_register_launch");
      expect(await client.callTool({ name: "bbgu_register_launch_receipt",
        arguments: { localId: "c76958bf-94bf-4307-b1d8-a3e26b289186" } }))
        .toMatchObject({ structuredContent: { status: "host_unverified" } });
    } finally {
      await client.close();
    }
    await cp(staged, installed, { recursive: true, filter: file => !file.endsWith("/node_modules") });
  } else {
    await mkdir(join(installed, "dist/mcp"), { recursive: true });
    await mkdir(join(installed, "dist/cli"), { recursive: true });
    await writeFile(join(installed, "dist/mcp/server.js"), "");
    await writeFile(join(installed, "dist/cli/register-launch.js"), "");
    await writeFile(join(installed, "register-activation.json"), JSON.stringify({
      host: "macos-codex-local-ask-for-approval", node,
    }), { mode: 0o600 });
  }
  await mkdir(join(installed, "node_modules"));
  const paths = { platform: "darwin" as const, packageRoot: installed, cacheRoot, node };
  expect(formalRegisterEnabled(paths)).toBe(true);
  expect(formalRegisterEnabled({ ...paths, platform: "linux" })).toBe(false);
  expect(formalRegisterEnabled({ ...paths, packageRoot: staged })).toBe(false);
  await chmod(join(installed, "register-activation.json"), 0o666);
  expect(formalRegisterEnabled(paths)).toBe(false);
});
