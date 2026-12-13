import { expect, test } from "@playwright/test";
import type { Page } from "playwright";
import { join } from "node:path";
import { describeQueryFailure, queryFailure } from "../src/cli/query-failure";
import { inspectQueryPage, readCaseQueryTotal } from "../src/browser/query";
import { portalHome } from "../src/browser/portal";
import { CaseStore } from "../src/records/store";
import { queryCases, refreshCaseListProgress, type PortalCase, type Query, type ResultPage } from "../src/workflows/case-query";

const intervals = [1, 2, 3, 4, 5].map(d => ({
  institutionCode: "TEST", startAt: `2026-12-0${d}T17:30`, endAt: `2026-12-0${d}T21:30`,
}));
const approved: PortalCase = { caseNumber: "DEMO", category: "register", progress: "已核准",
  rocSubmittedDate: "1151104", intervals };
const draft: PortalCase = { ...approved, progress: "未送審", rocSubmittedDate: null };
const filter = { caseNumber: "DEMO" };
const page = (...rows: PortalCase[]): ResultPage => ({ cases: rows, coverage: "complete" });

type ResultText = { text: string; parent?: ResultText };

function queryResultPage(...visibleTexts: (string | ResultText)[]) {
  const nodes = visibleTexts.map(value => typeof value === "string" ? { text: value } : value);
  const matchesText = (value: string, pattern: string | RegExp) =>
    typeof pattern === "string" ? value.includes(pattern) : pattern.test(value);
  class TextLocator {
    constructor(private readonly matches: ResultText[]) {}
    or(other: TextLocator) { return new TextLocator([...this.matches, ...other.matches]); }
    filter(options: { hasText?: RegExp }) {
      const pattern = options.hasText;
      return pattern ? new TextLocator(this.matches.filter(node => matchesText(node.text, pattern))) : this;
    }
    locator(selector: string) {
      const parents = this.matches.map(node => selector === "xpath=.." ? node.parent : node.parent?.parent);
      return new TextLocator(parents.filter(parent => parent !== undefined));
    }
    first() { return new TextLocator(this.matches.slice(0, 1)); }
    async isVisible() { return this.matches.length > 0; }
    async waitFor() { if (!this.matches.length) throw Error("fixture_wait_timeout"); }
    async innerText() { await this.waitFor(); return this.matches[0].text; }
  }
  return {
    url: () => portalHome,
    getByText: (pattern: string | RegExp) => new TextLocator(nodes.filter(node => matchesText(node.text, pattern))),
  } as unknown as Page;
}

test("the portal's zero counter and no-results notice establish an empty search", async () => {
  const notice = "您輸入的條件範圍查無資料，請重新輸入";
  const counter = "目前筆數/總筆數:0/0";
  await expect(readCaseQueryTotal(queryResultPage(counter, notice))).resolves.toBe(0);
  await expect(readCaseQueryTotal(queryResultPage("目前筆數 / 總筆數： 0 / 0", notice))).resolves.toBe(0);
  await expect(readCaseQueryTotal(queryResultPage(counter))).rejects.toThrow("fixture_wait_timeout");
  await expect(readCaseQueryTotal(queryResultPage(notice, "目前筆數/總筆數:0/2"))).rejects.toThrow("unexpected_result");
  await expect(readCaseQueryTotal(queryResultPage(counter, notice, "查詢成功！共 2 筆資料"))).rejects.toThrow("unexpected_result");
  await expect(readCaseQueryTotal(queryResultPage("查詢成功！共 0 筆資料"))).resolves.toBe(0);
  await expect(readCaseQueryTotal(queryResultPage("查詢成功！共 2 筆資料"))).resolves.toBe(2);
});

test("the counter located by Codegen can expose its total in a neighboring element", async () => {
  const notice = "您輸入的條件範圍查無資料，請重新輸入";
  const text = "目前筆數/總筆數:0/";
  const counterWithTotal = (total: number) => ({ text, parent: { text: `${text}\n${total}\n查詢結果` } });
  await expect(readCaseQueryTotal(queryResultPage(counterWithTotal(0), notice))).resolves.toBe(0);
  await expect(readCaseQueryTotal(queryResultPage(counterWithTotal(10), notice))).rejects.toThrow("unexpected_result");
  await expect(readCaseQueryTotal(queryResultPage(text, notice))).rejects.toThrow("fixture_wait_timeout");
});

test("a list summary refreshes a known registration while preserving both sets of shifts and its history", ({}, info) => {
  const file = info.outputPath("known-case.sqlite");
  let now = new Date("2026-12-05T09:00:00Z");
  const store = new CaseStore(file, () => now);
  const localId = store.prepare("register", intervals);
  const actual = intervals.slice(1);
  try {
    store.syncSubmitted({ caseNumber: "DEMO", category: "register", progress: "審核中",
      submittedDate: "2026-11-04", actual }, localId);
    const original = store.read(localId)!;
    now = new Date("2026-12-06T09:00:00Z");
    refreshCaseListProgress(store, "register", [{ caseNumber: "DEMO", progress: "已核准", rocSubmittedDate: "1151104" }]);
    expect(store.read(localId)).toEqual({ ...original, progress: "已核准", lastCheckedAt: now.toISOString() });
    expect(original.prefill).toEqual(intervals);
    expect(original.actual).toEqual(actual);
  } finally { store.close(); }
  const reopened = new CaseStore(file);
  try {
    expect(reopened.findByNumber("DEMO")).toMatchObject({ localId, progress: "已核准", actual });
  } finally { reopened.close(); }
});

test("list summaries leave missing, unmatched, draft, and ambiguous cases alone", ({}, info) => {
  const store = new CaseStore(info.outputPath("unmatched-cases.sqlite"));
  try {
    const localId = store.syncSubmitted({ caseNumber: "DEMO", category: "register", progress: "審核中",
      submittedDate: "2026-11-04", actual: intervals });
    const draftId = store.syncDraft({ caseNumber: "DRAFT", category: "register" }, intervals);
    const original = store.read(localId);
    const originalDraft = store.read(draftId);
    const summary = { caseNumber: "DEMO", progress: "已核准", rocSubmittedDate: "1151104" };
    refreshCaseListProgress(store, "change", [summary]);
    for (const rows of [
      [],
      [{ ...summary, caseNumber: "EXTERNAL" }],
      [{ ...summary, caseNumber: "DRAFT" }],
      [{ ...summary, progress: "未送審" }],
      [{ ...summary, rocSubmittedDate: "1151105" }],
      [{ ...summary, rocSubmittedDate: "1151131" }],
      [summary, { ...summary, progress: "退回" }],
    ]) refreshCaseListProgress(store, "register", rows);
    expect(store.read(localId)).toEqual(original);
    expect(store.read(draftId)).toEqual(originalDraft);
    expect(store.findByNumber("EXTERNAL")).toBeUndefined();
  } finally { store.close(); }
});

test("external draft survives reopening and becomes one submitted case with five actual dates", async ({}, info) => {
  const file = join(info.outputDir, "records.sqlite");
  const first = new CaseStore(file);
  let id: string;
  try {
    const result = await queryCases(first, filter, async function* () { yield page(draft, draft); });
    expect(result.status).toBe("ok");
    id = result.cases[0].localId;
    expect(result.cases).toEqual([{ localId: id, progress: "未送審", submittedDate: null }]);
    expect(first.read(id)).toMatchObject({ state: "prepared", actual: [], prefill: intervals });
  } finally { first.close(); }
  const store = new CaseStore(file);
  try {
    const reviewing = { ...approved, progress: "審核中" };
    for (const row of [reviewing, approved]) {
      const result = await queryCases(store, filter, async function* () { yield page(row); yield page(row); });
      expect(result).toMatchObject({ source: "portal", status: "ok",
        cases: [{ localId: id, progress: row.progress, submittedDate: "2026-11-04" }] });
    }
    expect(store.read(id)).toMatchObject({ state: "submitted", prefill: intervals, actual: intervals });
    const cached = await queryCases(store, filter, () => { throw Error("unexpected lookup"); });
    expect(cached.source).toBe("local");
    const refreshed = await queryCases(store, filter, async function* () { yield page({ ...approved, progress: "已撤案" }); }, true);
    expect(refreshed.cases[0]).toEqual({ localId: id, progress: "已撤案", submittedDate: "2026-11-04" });
    expect(() => store.syncDraft(draft, [])).toThrow("stale_draft");
  } finally { store.close(); }
});

test("separate status searches respect filters and report partial and rejected ranges", async ({}, info) => {
  const store = new CaseStore(join(info.outputDir, "records.sqlite"));
  const calls: Query[] = [];
  const dates = { from: "2026-12-01", to: "2026-12-05" };
  const query: Query = { dates, category: "register", progress: ["未送審", "審核中", "已核准"] };
  try {
    const result = await queryCases(store, query, async function* (q) {
      calls.push(q);
      if (q.progress?.includes("未送審")) yield { coverage: "rejected", cases: [] };
      else yield { coverage: "partial", coveredDates: { ...dates, to: dates.from },
        cases: [approved, { ...approved, caseNumber: "OTHER", intervals: intervals.slice(1) }] };
    });
    expect(calls).toEqual([{ ...query, progress: ["未送審"] }, { ...query, progress: ["審核中", "已核准"] }]);
    expect(result.status).toBe("pending_verification");
    expect(result.coverage.map(c => c.status)).toEqual(["rejected", "partial"]);
    expect(result.cases).toHaveLength(1);
    expect(store.findByNumber("OTHER")).toBeUndefined();
    expect((await queryCases(store, {}, () => { throw Error(); })).status).toBe("needs_input");
    expect((await queryCases(store, filter, async function* () { yield page(); }, true)).status).toBe("pending_verification");
  } finally { store.close(); }
});

test("case summaries retain the same public fields for cached and refreshed results and hide provider errors", async ({}, info) => {
  const store = new CaseStore(info.outputPath("query-summary.sqlite"));
  const privateNumber = "BBGU_PRIVATE_FIXTURE_CASE";
  const query = { caseNumber: privateNumber };
  const row = { ...approved, caseNumber: privateNumber };
  try {
    const initial = await queryCases(store, query, async function* () { yield page(row); });
    expect(initial).toMatchObject({ source: "portal", status: "ok" });
    const localId = initial.cases[0].localId;
    const summary = [{ localId, progress: "已核准", submittedDate: "2026-11-04" }];
    expect(initial.cases).toEqual(summary);

    let calls = 0;
    const read = async function* () { calls++; yield page(row); };
    const cached = await queryCases(store, query, read);
    expect(cached).toMatchObject({ source: "local", status: "ok" });
    expect(cached.cases).toEqual(summary);
    expect(calls).toBe(0);
    const refreshed = await queryCases(store, query, read, true);
    expect(refreshed).toMatchObject({ source: "portal", status: "ok" });
    expect(refreshed.cases).toEqual(summary);
    expect(calls).toBe(1);

    const failed = await queryCases(store, query, async function* () { throw Error(privateNumber); }, true);
    expect(failed).toMatchObject({ source: "portal", status: "pending_verification", cases: [] });
    expect(JSON.stringify([initial, cached, refreshed, failed])).not.toContain(privateNumber);
  } finally {
    store.close();
  }
});

test("query fills a fresh form without clickable labels or the optional status 05", async () => {
  const actions: string[] = [];
  let submitted = false;
  const control = (key: string) => ({
    filter() { return this; },
    waitFor: async () => { actions.push("wait " + key); },
    locator: (id: string) => control(id),
    getByRole: (_role: string, options: { name: string }) => control(options.name),
    inputValue: async () => key === "select#SearchType" ? "01" : "",
    isVisible: async () => true,
    count: async () => key === "#SearchStatus2_05" ? 0 : 1,
    isChecked: async () => {
      if (key === "#SearchStatus2_05") throw Error("missing_status");
      return key === "#SearchStatus2_02";
    },
    check: async () => { actions.push("check " + key); },
    uncheck: async () => { actions.push("uncheck " + key); },
    fill: async (value: string) => { actions.push("fill " + key + " " + value); },
    all: async () => [],
    click: async () => { actions.push("click " + key); submitted = true; },
  });
  const fixture = {
    url: () => portalHome,
    locator: control,
    getByText: (pattern: string | RegExp) =>
      (submitted ? queryResultPage("查詢成功！共 0 筆資料") : queryResultPage()).getByText(pattern),
  } as unknown as Page;
  const result = await inspectQueryPage(fixture, { category: "register", progress: ["審核中"], caseNumber: "DEMO" });
  expect(result.total).toBe(0);
  expect(actions).toEqual(["wait #main_form", "check 其他狀態", "check #SearchStatus2_01",
    "uncheck #SearchStatus2_02", "fill #main_form #SUP_ID DEMO", "click 送出"]);
});

test("query errors identify the step without exposing form data to MCP", () => {
  const failure = describeQueryFailure("設定進度「審核中」", Error("strict mode violation PRIVATE_CASE"));
  expect(queryFailure.parse(failure)).toEqual({ status: "failed", stage: "申請進度", reason: "符合多個控制項" });
  expect(queryFailure.safeParse({ ...failure, reason: "PRIVATE_CASE" }).success).toBe(false);
  const timeout = Object.assign(Error("PRIVATE_CASE"), { name: "TimeoutError" });
  expect(describeQueryFailure("選取申請類別（SearchType）", timeout)).toEqual({
    status: "failed", stage: "申請類別", reason: "等待逾時",
  });
});
