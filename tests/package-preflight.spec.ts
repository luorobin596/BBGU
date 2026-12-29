import { spawnSync } from "node:child_process";
import { chmod, cp, link, lstat, mkdir, readdir, readFile, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { expect, test } from "@playwright/test";
import { stagePackagePayload } from "../scripts/package-preflight.mjs";
import { normalizeStagedDependencyCode } from "../scripts/package-openai.mjs";
import { busyMessage } from "../src/shared/busy";
import { CaseStore } from "../src/records/store";

const repository = fileURLToPath(new URL("../", import.meta.url));

test("staging normalizes dependency JavaScript without changing linked originals", async ({}, info) => {
  const root = info.outputPath("node_modules");
  await mkdir(root, { recursive: true });
  const original = info.outputPath("original.js");
  const staged = join(root, "module.js");
  const other = join(root, "private.txt");
  await writeFile(original, "export const value = 1;");
  await chmod(original, 0o600);
  await link(original, staged);
  await writeFile(other, "private", { mode: 0o600 });
  await normalizeStagedDependencyCode(root);
  expect(await readFile(staged, "utf8")).toBe(await readFile(original, "utf8"));
  expect((await lstat(staged)).mode & 0o777).toBe(0o644);
  expect((await lstat(original)).mode & 0o777).toBe(0o600);
  expect((await lstat(other)).mode & 0o777).toBe(0o600);
});

test("packaged skills expose four workflows with working shared and local references", async ({}, info) => {
  const payload = info.outputPath("payload");
  await mkdir(info.outputDir, { recursive: true });
  await stagePackagePayload(payload);
  const template = await readFile(join(payload, "skills/references/session-busy.md"), "utf8");
  expect(template.split("\n").filter(line => line.startsWith("> ")).map(line => line.slice(2)).join("\n\n")).toBe(busyMessage);
  expect(template).toContain("缺少、為 null 或空白");
  const names = ["cancel", "case-query", "change", "register"];
  const entries = await readdir(join(payload, "skills"), { recursive: true });
  expect(entries.filter(path => path.endsWith("SKILL.md")).sort())
    .toEqual(names.map(name => join(name, "SKILL.md")));
  const sections = ["Objective", "Inputs", "Constraints", "Workflow", "Decision Rules", "Resources", "Verification", "Output and Handoff"];
  for (const name of names) {
    const folder = join("skills", name);
    const skill = join(folder, "SKILL.md");
    const body = await readFile(join(payload, skill), "utf8");
    expect(body).toBe(await readFile(join(repository, skill), "utf8"));
    const header = body.match(/^---\nname: (.+)\ndescription: >-\n((?:  .+\n)+)---\n/);
    expect(header?.[1]).toBe(name);
    expect(header?.[2].trim()).toMatch(/^使用者希望[\s\S]+時使用。$/);
    expect(body).toMatch(/^# [A-Za-z]/m);
    expect(body).not.toMatch(/^#+ .*\p{Script=Han}/mu);
    expect(body.match(/^## .+$/gm)).toEqual(sections.map((title, i) => `## ${i + 1}. ${title}`));
    const links = [...body.matchAll(/\]\(([^)]+\.md)\)/g)].map(match => join(folder, match[1]));
    expect(body).toMatch(/session_busy.*references\/session-busy\.md/);
    const expected = [join("skills", "references", "institution-resolution.md"), join("skills", "references", "session-busy.md")];
    if (name === "register") expected.push(join(folder, "references", "institution-settings.md"));
    expect(links.sort()).toEqual(expected.sort());
    for (const path of links) {
      expect(await readFile(join(payload, path), "utf8")).toBe(await readFile(join(repository, path), "utf8"));
    }
  }
});

test("package payload launches relative to the package from another directory", async ({}, info) => {
  const payload = info.outputPath("payload");
  await mkdir(info.outputDir, { recursive: true });
  await stagePackagePayload(payload);
  await symlink(join(repository, "node_modules"), join(payload, "node_modules"), "junction");
  const cli = spawnSync(process.execPath, [join(payload, "dist", "cli", "index.js"), "--help"], {
    cwd: info.outputDir, encoding: "utf8", timeout: 5000,
  });
  expect(cli.status).toBe(0);
  expect(cli.stdout).toContain("Usage: bbgu");
  const client = new Client({ name: "payload-test", version: "1.0.0" });
  const config = JSON.parse(await readFile(join(payload, "mcp.json"), "utf8"));
  const server = config.mcpServers.bbgu;
  expect(server).toMatchObject({ type: "stdio", command: "node", cwd: "${PLUGIN_ROOT}" });
  try {
    await client.connect(new StdioClientTransport({
      command: server.command, args: server.args.map((path: string) => path.replace("${PLUGIN_ROOT}", payload)),
      cwd: info.outputDir, stderr: "pipe",
    }));
    expect((await client.listTools()).tools.map(tool => tool.name)).toContain("bbgu_register_prepare");
    expect(await client.callTool({ name: "bbgu_settings_find_institution", arguments: { name: "甲機構" } }))
      .toMatchObject({ structuredContent: { status: "host_unverified" } });
  } finally {
    await client.close();
  }
});

test("payload excludes recordings, databases, secrets and stray build output", async ({}, info) => {
  const source = info.outputPath("source");
  const target = info.outputPath("payload");
  await mkdir(source, { recursive: true });
  const clean = info.outputPath("clean-payload");
  await stagePackagePayload(clean);
  await cp(join(clean, "dist"), join(source, "dist"), { recursive: true });
  for (const path of ["src", "skills", "platforms", "package.json", "package-lock.json"]) {
    await cp(join(repository, path), join(source, path), { recursive: true });
  }
  const omitted = [".env", "dist/recording.har", "dist/temporary.db", "dist/private.js", "skills/register/capture.png",
    "skills/references/private.md", "skills/register/references/draft.md"];
  for (const name of omitted) await writeFile(join(source, name), "BBGU_SYNTHETIC_UNPACKAGED_MARKER");
  await stagePackagePayload(target, source);
  const entries = await readdir(target, { recursive: true });
  for (const name of omitted) expect(entries).not.toContain(join(...name.split("/")));
  expect(entries).toContain(join("dist", "mcp", "server.js"));
});

test("rerunning SQLite initialization preserves data outside the payload", async ({}, info) => {
  const data = info.outputPath("fixture-data", "cases.sqlite");
  const payload = info.outputPath("payload");
  const before = new CaseStore(data);
  let localId: string;
  try {
    localId = before.syncSubmitted({
      caseNumber: "BBGU-SYNTHETIC-PREFLIGHT", category: "register", progress: "已核准", submittedDate: "2026-12-03",
      actual: [{ institutionCode: "DEMO", startAt: "2026-12-03T09:00", endAt: "2026-12-03T12:00" }],
    });
  } finally {
    before.close();
  }
  await stagePackagePayload(payload);
  const after = new CaseStore(data);
  try {
    expect(after.read(localId!)).toMatchObject({ state: "submitted", caseNumber: "BBGU-SYNTHETIC-PREFLIGHT" });
  } finally {
    after.close();
  }
  expect(await readdir(payload, { recursive: true })).not.toContain("cases.sqlite");
});
