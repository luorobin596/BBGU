import { expect, test } from "@playwright/test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { fork } from "node:child_process";
import { once } from "node:events";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { callQuery, queryError } from "../src/mcp/tools/query";
import { detailTime, readSupportIntervals } from "../src/browser/query";
import { CaseStore } from "../src/records/store";

test("stdio exposes query, validates conditions and keeps the unverified host closed", async () => {
  const client = new Client({ name: "fixture", version: "1" });
  try {
    await client.connect(new StdioClientTransport({ command: process.execPath,
      args: [fileURLToPath(new URL("../dist/mcp/server.js", import.meta.url))] }));
    const names = (await client.listTools()).tools.map(tool => tool.name);
    expect(names).toContain("bbgu_case_query");
    for (const name of ["bbgu_cancel", "bbgu_change", "bbgu_removal_lookup", "bbgu_removal_result"]) {
      expect(names).toContain(name);
      const result = await client.callTool({ name, arguments: {} });
      expect(result.structuredContent).toEqual({ status: "host_unverified" });
    }
    const base = { category: "register", progress: ["審核中", "已核准"] };
    for (const [extra, status] of [
      [{ institutionName: "DEMO" }, "needs_input"],
      [{ caseNumber: "DEMO", path: "/private" }, "invalid_input"],
      [{ caseNumber: "DEMO", forceRefresh: true }, "host_unverified"],
    ] as const) {
      const result = await client.callTool({ name: "bbgu_case_query", arguments: { ...base, ...extra } });
      expect(result.structuredContent).toEqual({ status });
    }
  } finally { await client.close(); }
});

test("fixed CLI worker sends only the approved case summary over IPC", async ({}, info) => {
  const root = info.outputDir;
  const file = join(root, ...(process.platform === "darwin" ? ["Library", "Application Support"] : []),
    "BBGU", "records", "cases.sqlite");
  const store = new CaseStore(file);
  const localId = store.syncSubmitted({ category: "register", caseNumber: "PRIVATE", submittedDate: "2026-12-09",
    progress: "已核准", actual: [{ institutionCode: "PRIVATE", startAt: "2026-12-11T08:00", endAt: "2026-12-11T10:00" }] });
  store.close();
  const child = fork(new URL("../dist/cli/index.js", import.meta.url), ["case-query", "--input", "-"], {
    execArgv: [], env: { HOME: root, USERPROFILE: root, LOCALAPPDATA: root, XDG_DATA_HOME: root },
    stdio: ["pipe", "ignore", "ignore", "ipc"],
  });
  try {
    const reply = once(child, "message");
    child.stdin!.end(JSON.stringify({ category: "register", progress: ["已核准"], caseNumber: "PRIVATE" }));
    expect((await reply)[0]).toEqual({ status: "ok", source: "local",
      cases: [{ localId, caseNumber: "PRIVATE", progress: "已核准", submittedDate: "2026-12-09",
        verification: "known", intervals: [{ institutionCode: "PRIVATE",
          startAt: "2026-12-11T08:00", endAt: "2026-12-11T10:00" }] }] });
  } finally { child.kill(); }
});

test("detail evidence requires valid calendar dates and explicit times", () => {
  expect(detailTime("115/12/4 星期五 08:00")).toBe("2026-12-04T08:00");
  for (const missing of ["星期五", "115/12/4", "115/2/30 08:00"]) expect(detailTime(missing)).toBeUndefined();
});

test("direct CLI report needs a real preview and cannot reverse a submission", async ({}, info) => {
  const root = info.outputDir;
  const file = join(root, ...(process.platform === "darwin" ? ["Library", "Application Support"] : []),
    "BBGU", "records", "cases.sqlite");
  const store = new CaseStore(file);
  try {
    const id = store.prepare("register", [{ institutionCode: "DEMO", startAt: "2027-01-01T09:00", endAt: "2027-01-01T12:00" }]);
    const report = async (progress: string) => {
      const child = fork(new URL("../dist/cli/index.js", import.meta.url), ["register-report", "--id", id, "--progress", progress], {
        execArgv: [], env: { HOME: root, USERPROFILE: root, LOCALAPPDATA: root, XDG_DATA_HOME: root },
        stdio: ["ignore", "pipe", "ignore", "ipc"],
      });
      let output = "";
      child.stdout!.on("data", chunk => { output += chunk; });
      await once(child, "close");
      return output.trim();
    };
    expect(await report("審核中")).toBe("needs_verification");
    store.mark(id, "ready_for_review");
    expect(await report("未送審")).toBe("recorded");
    expect(await report("審核中")).toBe("recorded");
    expect(await report("未送審")).toBe("needs_verification");
    expect(store.read(id)?.progress).toBe("審核中");
  } finally { store.close(); }
});

test("a failed MCP approval identifies the stage without disclosing request data", async () => {
  const server = { elicitInput: async () => { throw Error("PRIVATE_CASE"); } };
  const reply = await callQuery(server as never, true, {
    category: "register", progress: ["審核中"], dates: { from: "2026-12-28", to: "2026-12-28" },
    institutionName: "PRIVATE_CLINIC", forceRefresh: true,
  }, 1, new AbortController().signal);
  expect(reply.structuredContent).toEqual({ status: "failed", stage: "查詢授權", reason: "未取得核准" });
  expect(JSON.stringify(reply)).not.toMatch(/PRIVATE|2026-12/);
  expect(reply.content[1]).toMatchObject({ text: expect.stringContaining("查詢授權") });
});

test("MCP makes the query failure visible in the user-facing response", () => {
  const reply = queryError({ status: "failed", stage: "啟動專用視窗", reason: "專用視窗仍在使用" });
  expect(reply.isError).toBe(true);
  expect(reply.content[1]).toMatchObject({ text: expect.stringContaining("專用視窗仍在使用") });
});

test("a listing without a unique browse link stays available for manual verification", async () => {
  for (const links of [0, 2]) {
    const locator = {
      getByRole: (role: string): unknown => role === "link" ? { count: async () => links } : locator,
      filter: () => locator,
      count: async () => 1,
    };
    const page = { ...locator, url: () => "https://euservice.mohw.gov.tw/fixture" };
    expect(await readSupportIntervals(page as never, "DEMO")).toEqual([]);
  }
});
