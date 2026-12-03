import { expect, test } from "@playwright/test";
import { join } from "node:path";
import { CaseStore } from "../src/records/store";
import { queryCases, type PortalCase, type Query, type ResultPage } from "../src/workflows/case-query";

const intervals = [1, 2, 3, 4, 5].map(d => ({
  institutionCode: "TEST", startAt: `2026-12-0${d}T17:30`, endAt: `2026-12-0${d}T21:30`,
}));
const approved: PortalCase = { caseNumber: "DEMO", category: "register", progress: "已核准",
  rocSubmittedDate: "1151104", intervals };
const draft: PortalCase = { ...approved, progress: "未送審", rocSubmittedDate: null };
const filter = { caseNumber: "DEMO" };
const page = (...rows: PortalCase[]): ResultPage => ({ cases: rows, coverage: "complete" });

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
