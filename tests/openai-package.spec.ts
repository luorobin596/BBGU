import { mkdir, readFile, symlink } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { ElicitRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { expect, test } from "@playwright/test";
import { stageOpenAiOfflineMarketplace } from "../scripts/package-openai.mjs";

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
