import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { CaseStore } from "../src/records/store";
import { executeQuery } from "../src/workflows/query-command";
import { queryEvidence, localQueryHistory } from "../src/workflows/query-evidence";
import { progressScope } from "../src/workflows/manual-deletion";
import { shifts } from "./register-fixture";

const query = { category: "register", caseNumber: "DEMO-101", intent: "status", forceRefresh: true } as const;
const empty = { total: 0, cases: [] };
const hit = { total: 1, cases: [{ caseNumber: query.caseNumber, progress: "未送審", rocSubmittedDate: null }] };
const noDetails = async () => [];

test("exact-case evidence distinguishes full absence, limited scope and incomplete lists", async ({}, info) => {
  const store = new CaseStore(info.outputPath("cases.sqlite"));
  try {
    const full = await executeQuery(store, query, async () => empty, noDetails);
    expect(full).toMatchObject({ evidence: { outcome: "not_found", caseOnly: true, checkedProgress: progressScope, matchCount: 0, listComplete: true } });
    expect(queryEvidence.safeParse("evidence" in full && full.evidence).success).toBe(true);
    const limited = await executeQuery(store, { ...query, progress: ["未送審"] }, async () => empty, noDetails);
    expect(limited).toMatchObject({ evidence: { outcome: "not_found_in_scope", checkedProgress: ["未送審"] } });
    const partial = await executeQuery(store, query, async q => q.progress[0] === "退回" ? { total: 2, cases: [] } : empty, noDetails);
    expect(partial).toMatchObject({ incompleteList: true, evidence: { outcome: "incomplete", listComplete: false, checkedProgress: progressScope.slice(0, 4) } });
    const filtered = await executeQuery(store, { ...query, dates: { from: "2026-12-03", to: "2026-12-03" } }, async () => empty, noDetails);
    expect(filtered).toMatchObject({ evidence: { outcome: "not_found_in_scope", caseOnly: false } });
    const found = await executeQuery(store, query, async q => q.progress[0] === "未送審" ? hit : empty, noDetails);
    expect(found).toMatchObject({ evidence: { outcome: "found", matchCount: 1 }, missingDetails: 1 });
  } finally { store.close(); }
});

test("conflict preserves local data and case-linked operation history", async ({}, info) => {
  const store = new CaseStore(info.outputPath("cases.sqlite"));
  try {
    const localId = store.prepare("register", [shifts[0]]);
    store.recordPreview(localId, query.caseNumber);
    store.reportPreview(localId, "未送審");
    const requestId = randomUUID();
    store.beginRemoval(requestId);
    store.bindDraftHandoff(requestId, "cancel", localId, query.caseNumber);
    store.updateRemoval(requestId, "pending_verification");
    const before = store.read(localId);
    const conflict = await executeQuery(store, query, async q => q.progress[0] === "未送審" ?
      { total: 1, cases: [{ ...hit.cases[0], rocSubmittedDate: "1151213" }] } : empty, noDetails);
    expect(conflict).toMatchObject({ evidence: { outcome: "conflict", matchCount: 1 },
      localHistory: { progress: "未送審", operations: [{ requestId, operation: "cancel", status: "pending_verification" }] } });
    expect(localQueryHistory.safeParse("localHistory" in conflict && conflict.localHistory).success).toBe(true);
    expect(store.read(localId)).toEqual(before);
  } finally { store.close(); }
});

test("a deleted local case found on the portal is a conflict without opening details", async ({}, info) => {
  const store = new CaseStore(info.outputPath("cases.sqlite"));
  try {
    const localId = store.prepare("register", [shifts[0]]);
    store.recordPreview(localId, query.caseNumber);
    store.reportPreview(localId, "未送審");
    const requestId = randomUUID();
    store.beginRemoval(requestId);
    store.bindDraftHandoff(requestId, "cancel", localId, query.caseNumber);
    store.updateRemoval(requestId, "pending_verification");
    store.recordManualDeletion(store.deletionCandidate(localId, query.caseNumber)!);
    const before = store.read(localId);
    const result = await executeQuery(store, query, async q => q.progress[0] === "未送審" ? hit : empty,
      async () => { throw Error("unexpected detail read"); });
    expect(result).toMatchObject({ evidence: { outcome: "conflict", matchCount: 1 },
      localHistory: { progress: "已刪除", operations: [{ requestId, operation: "cancel", status: "deleted" }] } });
    expect(store.read(localId)).toEqual(before);
  } finally { store.close(); }
});
