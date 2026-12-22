import { expect, test } from "@playwright/test";
import { CaseStore } from "../src/records/store";
import { executeQuery, type QueryRequest } from "../src/workflows/query-command";
import { request } from "../src/shared/protocol";
import { shifts } from "./register-fixture";

const local = { category: "register", localOnly: true } as const;
const dates = { from: "2026-12-03", to: "2026-12-03" };

test("local only keeps preview numbers and never falls through to portal", async ({}, info) => {
  const store = new CaseStore(info.outputPath("db"));
  const unexpected = async (): Promise<never> => { throw Error("unexpected portal call"); };
  const query = (filter: Partial<QueryRequest>) => executeQuery(store, { ...local, ...filter }, unexpected, unexpected);
  try {
    expect(request("case-query", { ...local, dates }).operation.input).toMatchObject(local);
    expect((await query({ dates })).cases).toEqual([]);
    const id = store.prepare("register", [shifts[0], shifts[3]]);
    store.recordPreview(id, "DEMO-101");
    expect((await query({ dates })).cases).toMatchObject([{ caseNumber: "DEMO-101", progress: "待確認", verification: "incomplete" }]);
    store.reportPreview(id, "未送審");
    for (const filter of [{ caseNumber: "DEMO-101" }, { localId: id }, { dates, institutionCode: "A" },
      { dates, institutionCode: "B" }, { caseNumber: "UNKNOWN" }]) {
      const found = store.matchingRegistrations(filter).map(r => r.localId);
      expect(found).toEqual(filter.institutionCode === "B" || filter.caseNumber === "UNKNOWN" ? [] : [id]);
      expect((await query(filter)).cases.map(r => r.localId)).toEqual(found);
    }
    for (const conflict of [{ forceRefresh: true }, { intent: "status" as const }, { forCancellation: true }])
      await expect(query({ dates, ...conflict })).rejects.toThrow("invalid_query");
  } finally { store.close(); }
});

test("closed registrations leave both active selections", async ({}, info) => {
  const store = new CaseStore(info.outputPath("db"));
  try {
    const id = store.syncSubmitted({ caseNumber: "DEMO-102", category: "register", progress: "審核中",
      submittedDate: "2026-12-01", actual: [shifts[0]] });
    store.recordRemoval(id, "DEMO-102", "審核中");
    expect(store.matchingRegistrations({ dates })).toEqual([]);
    expect(store.matchingCases("register", { dates })).toEqual([]);
  } finally { store.close(); }
});
