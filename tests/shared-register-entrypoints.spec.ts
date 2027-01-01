import { fork } from "node:child_process";
import { once } from "node:events";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { ElicitRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { expect, test } from "@playwright/test";
import { CaseStore } from "../src/records/store";

const cli = fileURLToPath(new URL("../dist/cli/index.js", import.meta.url));
const preload = fileURLToPath(new URL("./fixtures/register-cli-preload.mjs", import.meta.url));
const mcp = fileURLToPath(new URL("./fixtures/register-launch-mcp.mjs", import.meta.url));
const browserEnv = Object.fromEntries(["PLAYWRIGHT_BROWSERS_PATH", "BBGU_TEST_CHROMIUM_EXECUTABLE"].flatMap(name =>
  process.env[name] ? [[name, process.env[name]!]] : []));
function data(kind: "medical" | "other") {
  return ["青禾東站", "青禾西站", "明川北站", "明川南站"].map((name, i) => ({
    name, code: i < 2 ? "DEMO-A" : "DEMO-B", city: "臺北市", district: "中正區", kind,
    address: ["甲路 10 號", "乙路 20 號", "丙路 30 號", "丁路 40 號"][i],
    times: [{ startDate: i % 2 ? "2027-12-05" : "2027-12-03", endDate: i % 2 ? "2027-12-05" : "2027-12-03",
      startTime: ["0800","0900","1000","1300"][i], endTime: ["0900","1000","1100","1400"][i] }],
  }));
}
function check(file: string, localId: string, visits: ReturnType<typeof data>) {
  const store = new CaseStore(file);
  try {
    const record = store.read(localId)!;
    expect(record.caseNumber).toBe("DEMO-FOUR");
    expect(record.prefill).toHaveLength(4);
    expect(new Set(record.prefill.map(i => i.location?.locationId)).size).toBe(4);
    for (const visit of visits) {
      const interval = record.prefill.find(i => i.location?.name === visit.name)!;
      expect(interval).toMatchObject({ institutionCode: visit.code, location: {
        name: visit.name, city: visit.city, district: visit.district, kind: visit.kind, address: visit.address, source: "user",
      }, startAt: visit.times[0].startDate + "T" + visit.times[0].startTime.replace(/^(..)/, "$1:"),
      endAt: visit.times[0].endDate + "T" + visit.times[0].endTime.replace(/^(..)/, "$1:") });
    }
    expect(store.findSavedLocations()).toEqual([]);
  } finally { store.close(); }
}

test("compiled CLI preserves four same-code locations through preview and SQLite", async ({}, info) => {
  test.setTimeout(60_000);
  const root = info.outputPath("cli");
  await mkdir(root, { recursive: true });
  const visits = data("medical");
  const input = join(root, "input.json");
  await writeFile(input, JSON.stringify({ groups: [visits] }));
  const child = fork(cli, ["register", "--input", input], { execArgv: ["--import", preload], silent: true,
    env: { ...process.env, BBGU_TEST_DIRECTORY: root, XDG_DATA_HOME: root, LOCALAPPDATA: root,
      BBGU_TEST_SHARED_LOCATIONS: JSON.stringify(visits) } });
  const exit = once(child, "exit");
  let output = "", errors = "";
  child.stdout!.on("data", v => { output += v; });
  child.stderr!.on("data", v => { errors += v; });
  const send = async (message: string) => { const reply = once(child, "message"); child.send(message); return (await reply)[0] as any; };
  try {
    await expect.poll(() => output, { timeout: 25_000 }).toMatch(/ready_for_review｜[\w-]+/);
    const id = output.match(/ready_for_review｜([\w-]+)/)![1];
    const preview = await send("review");
    expect(preview.fixtureError).toBeUndefined();
    expect(preview.prepared).toContain("青禾東站");
    expect(preview.prepared).toContain("明川南站");
    expect(preview.actions).not.toContain("submit");
    await expect.poll(() => output, { timeout: 10_000 }).toContain("pending_verification");
    await send("close");
    expect(await exit, errors).toEqual([0, null]);
    const base = process.platform === "darwin" ? join(root, "Library", "Application Support") : root;
    check(join(base, "BBGU", "records", "cases.sqlite"), id, visits);
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGTERM");
    await exit;
  }
});

test("MCP launch approves and preserves one four-location group through the independent preview", async ({}, info) => {
  test.setTimeout(60_000);
  const root = info.outputPath("mcp");
  await mkdir(root, { recursive: true });
  const visits = data("other");
  const messages: string[] = [];
  const client = new Client({ name: "shared-location-test", version: "1" }, { capabilities: { elicitation: { form: {} } } });
  client.setRequestHandler(ElicitRequestSchema, async ({ params }) => {
    messages.push(params.message); return { action: "accept", content: {} };
  });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [mcp], stderr: "pipe",
    env: { BBGU_TEST_DIRECTORY: root, XDG_CONFIG_HOME: root, BBGU_TEST_VISIBLE_REGISTER: "0",
      BBGU_TEST_SHARED_LOCATIONS: JSON.stringify(visits), ...browserEnv } }));
  try {
    const result = await client.callTool({ name: "bbgu_register_launch", arguments: { groups: [visits] } });
    expect(result.structuredContent).toMatchObject({ status: "accepted" });
    const id = String(result.structuredContent!.localId);
    expect(messages).toHaveLength(2);
    for (const message of messages) {
      expect(message).toContain("第 1 組");
      expect(message).not.toContain("第 2 組");
      for (const visit of visits) expect(message).toContain(visit.name);
    }
    await client.close();
    const file = join(root, "cases.sqlite");
    await expect.poll(() => {
      try {
        const db = new DatabaseSync(file, { readOnly: true });
        try { return db.prepare("SELECT c.state FROM register_launch_cases l JOIN cases c ON c.localId=l.caseId WHERE l.launchId=?").get(id)?.state; }
        finally { db.close(); }
      } catch { return undefined; }
    }, { timeout: 20_000 }).toBe("pending_verification");
    await writeFile(join(root, "review-when-ready"), "");
    await expect.poll(() => readFile(join(root, "reviewed"), "utf8").catch(() => ""), { timeout: 8000 }).toBe("跨程序人工覆核");
    await expect.poll(() => readFile(join(root, "worker-closed"), "utf8").catch(() => ""), { timeout: 8000 }).toBe("closed");
    const db = new DatabaseSync(file, { readOnly: true });
    let caseId: string;
    try { caseId = String(db.prepare("SELECT caseId FROM register_launch_cases WHERE launchId=? AND groupIndex=0").get(id)?.caseId); }
    finally { db.close(); }
    check(file, caseId!, visits);
  } finally {
    await client.close();
    await writeFile(join(root, "review-when-ready"), "");
  }
});
