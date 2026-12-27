import { expect, test } from "@playwright/test";
import type { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { CaseStore } from "../src/records/store";
import { callQuery } from "../src/mcp/tools/query";
import { queryConnection } from "../src/mcp/query-connection";
import { callRemoval } from "../src/mcp/tools/removal";
import { confirmManualDeletion, startDeletionCheck } from "../src/mcp/tools/manual-deletion";
import { executeQuery } from "../src/workflows/query-command";
import { runRegistration } from "../src/workflows/register";
import { shifts, visit } from "./register-fixture";

const query = { category: "register", caseNumber: "DEMO-101", intent: "status" } as const;
const statuses = ["未送審", "審核中", "已核准", "不核准", "退回", "註銷", "申請撤案"];
const empty = { total: 0, cases: [] };
const intervals = [shifts[0], shifts[1]];
const unexpected = async (): Promise<never> => { throw Error("unexpected operation"); };
function seed(store: CaseStore) {
  const id = store.prepare("register", intervals);
  store.recordPreview(id, query.caseNumber);
  store.mark(id, "pending_verification");
  store.reportPreview(id, "未送審");
  return id;
}

test("only seven complete single-status misses for the exact local draft offer a correction", async ({ }, info) => {
  const store = new CaseStore(info.outputPath("db"));
  try {
    const id = seed(store);
    const before = store.read(id);
    const calls: string[][] = [];
    const result = await executeQuery(store, query, async q => {
      expect(q.caseNumber).toBe(query.caseNumber);
      expect(q.dates).toBeUndefined();
      calls.push(q.progress);
      return empty;
    }, unexpected);
    expect(calls).toEqual(statuses.map(s => [s]));
    expect(result).toMatchObject({ status: "manual_deletion_check", cases: [], draft: { localId: id, intervals } });
    for (const request of [{ ...query, progress: ["未送審"] }, { ...query, caseNumber: "UNKNOWN" },
    { category: "register" as const, intent: "discover" as const, dates: { from: "2026-12-03", to: "2026-12-03" } }]) {
      expect(await executeQuery(store, request, async () => empty, unexpected)).not.toHaveProperty("draft");
    }
    const noNumber = store.prepare("register", intervals);
    expect(await executeQuery(store, { category: "register", intent: "status", localId: noNumber },
      unexpected, unexpected)).toMatchObject({ status: "needs_input" });
    const partial = await executeQuery(store, query, async q => q.progress[0] === "退回" ? { total: 2, cases: [] } : empty, unexpected);
    expect(partial).toMatchObject({ incompleteList: true, coverage: { listComplete: false, checkedProgress: statuses.slice(0, 4), matchCount: 0 } });
    expect(partial).not.toHaveProperty("draft");
    await expect(executeQuery(store, query, async q => q.progress[0] === "申請撤案" ? unexpected() : empty, unexpected)).rejects.toThrow();
    expect(store.read(id)).toEqual(before);
  } finally { store.close(); }
});

for (const hit of statuses) {
  test("a single hit updates the original instead of offering deletion: " + hit, async ({}, info) => {
    const store = new CaseStore(info.outputPath("db"));
    try {
      const id = seed(store);
      const match = await executeQuery(store, query, async q => q.progress[0] === hit ?
        { total: 1, cases: [{ caseNumber: query.caseNumber, progress: hit, rocSubmittedDate: hit === "未送審" ? null : "1151201" }] } : empty,
        async () => []);
      expect(match).toMatchObject({ status: "ok", coverage: {
        checkedProgress: statuses.slice(0, statuses.indexOf(hit) + 1), matchCount: 1 } });
      expect(match).not.toHaveProperty("draft");
      expect(store.read(id)).toMatchObject({ progress: hit, submittedDate: hit === "未送審" ? null : "2026-12-01",
        actual: [], prefill: intervals });
    } finally { store.close(); }
  });
}

test("MCP hands off an opaque one-use offer, reads back the original and unblocks only that case", async ({ }, info) => {
  const file = info.outputPath("db");
  const store = new CaseStore(file);
  try {
    const id = seed(store);
    const other = store.prepare("register", [shifts[1]]);
    const prompts: string[] = [];
    const server = {
      elicitInput: async ({ message }: { message: string }) => {
        prompts.push(message);
        return { action: "accept" };
      }
    } as unknown as Server;
    const signal = new AbortController().signal;
    queryConnection(server).query = async () => ({
      ...await executeQuery(store, query, async () => empty, unexpected), source: "portal",
    });
    const offer = (await callQuery(server, true, query, 1, signal)).structuredContent!;
    expect(offer).toMatchObject({ status: "manual_deletion_check", intervals, caseNumber: query.caseNumber });
    expect(offer).not.toHaveProperty("draft");
    expect(offer).not.toHaveProperty("revision");
    expect(store.findOpenRegistrations([shifts[0]])).toEqual([id]);
    const input = { caseNumber: query.caseNumber, manualDeletionId: String(offer.manualDeletionId), confirmedManualDeletion: true } as const;
    for (const extra of [{ confirmedManualDeletion: false }, { progress: "未送審" }, { manualDeletionId: undefined }]) {
      expect((await callRemoval(server, true, "bbgu_cancel", { ...input, ...extra }, 2, signal)).structuredContent?.status).toBe("invalid_input");
    }
    expect(prompts).toHaveLength(1);
    const apply = () => callRemoval(server, true, "bbgu_cancel", input, 3, signal, () => new CaseStore(file));
    expect((await apply()).structuredContent).toMatchObject({ status: "manual_deletion_recorded", progress: "已刪除", intervals });
    expect((await apply()).structuredContent?.status).toBe("needs_verification");
    expect(prompts).toHaveLength(2);
    for (const text of [query.caseNumber, ...intervals.flatMap(i => [i.startAt, i.endAt])]) expect(prompts[1]).toContain(text);
    expect(store.findByNumber(query.caseNumber)).toMatchObject({ localId: id, progress: "已刪除", prefill: intervals });
    expect(store.read(id)?.events.filter(e => e.result === "manual:已刪除")).toHaveLength(1);
    const history = await executeQuery(store, { category: "register", caseNumber: query.caseNumber }, unexpected, unexpected);
    expect(history.cases).toMatchObject([{ localId: id, progress: "已刪除" }]);
    expect(store.findOpenRegistrations([shifts[0]])).toEqual([]);
    expect(store.findOpenRegistrations([shifts[1]])).toEqual([other]);
    let checks = 0;
    const [fresh] = await runRegistration(store, [[{ ...visit("A", [shifts[0]]), code: "A" }]], {
      search: async () => { checks++; return { complete: true, cases: [] }; }, prepare: async () => "DEMO-102",
    });
    expect(checks).toBeGreaterThan(0);
    expect(fresh.status).toBe("ready_for_review");
    expect(fresh.localId).not.toBe(id);
  } finally { store.close(); }
});

for (const reason of ["decline", "cancel", "timeout", "abort", "changed", "new search", "other connection", "wrong number", "expired"]) {
  test("manual correction stops without writing on " + reason, async ({ }, info) => {
    const file = info.outputPath("db");
    const store = new CaseStore(file);
    const now = Date.now;
    try {
      const id = seed(store);
      const controller = new AbortController();
      const server = {
        elicitInput: async () => {
          if (reason === "timeout") throw Error("timeout");
          if (reason === "abort") controller.abort();
          if (reason === "changed") store.reportPreview(id, "審核中");
          if (reason === "new search") startDeletionCheck(server);
          if (reason === "expired") Date.now = () => now() + 600001;
          return { action: ["decline", "cancel"].includes(reason) ? reason : "accept" };
        }
      } as unknown as Server;
      const offer = startDeletionCheck(server)(store.deletionCandidate(id, query.caseNumber)!);
      const result = await confirmManualDeletion(reason === "other connection" ? {} as Server : server, {
        caseNumber: reason === "wrong number" ? "DEMO-999" : query.caseNumber,
        confirmedManualDeletion: true, manualDeletionId: String(offer.structuredContent!.manualDeletionId),
      }, 1, controller.signal, () => new CaseStore(file));
      expect(["not_applied", "needs_verification"]).toContain(result.structuredContent?.status);
      expect(store.read(id)?.progress).toBe(reason === "changed" ? "審核中" : "未送審");
      expect(store.findOpenRegistrations(intervals)).toEqual([id]);
    } finally { Date.now = now; store.close(); }
  });
}

test("an adopted draft preserves its original institution, verification source and shifts", async ({ }, info) => {
  const store = new CaseStore(info.outputPath("db"));
  try {
    const localId = store.adoptCase({ caseNumber: query.caseNumber, progress: "未送審", submittedDate: null },
      intervals, ["測試機構", "測試機構"], "user");
    const check = await executeQuery(store, { category: "register", localId, intent: "status" },
      async () => empty, unexpected);
    if (!("draft" in check) || !check.draft) throw Error("missing evidence");
    expect(() => store.recordManualDeletion({ ...check.draft, intervals: [intervals[0]] })).toThrow("case_identity_conflict");
    expect(store.read(localId)?.progress).toBe("未送審");
    store.recordManualDeletion(check.draft);
    expect(store.findByNumber(query.caseNumber)).toMatchObject({
      localId, progress: "已刪除", prefill: intervals, detailSource: "user", institutionNames: ["測試機構", "測試機構"],
    });
  } finally { store.close(); }
});

test("a concurrent change during platform searches invalidates the offer", async ({ }, info) => {
  const store = new CaseStore(info.outputPath("db"));
  try {
    const id = seed(store);
    const result = await executeQuery(store, query, async q => {
      if (q.progress[0] === "退回") store.reportPreview(id, "審核中");
      return empty;
    }, unexpected);
    expect(result).not.toHaveProperty("draft");
    expect(store.read(id)?.progress).toBe("審核中");
  } finally { store.close(); }
});

for (const operation of ["cancel", "change"] as const) {
  test(operation + " interrupted draft handoff can be reconciled once without resubmission", async ({}, info) => {
    const file = info.outputPath("db");
    const store = new CaseStore(file);
    try {
      const id = seed(store);
      const request = crypto.randomUUID();
      store.beginRemoval(request);
      store.bindDraftHandoff(request, operation, id, query.caseNumber);
      store.updateRemoval(request, "ready_for_review");
      expect(store.deletionCandidate(id, query.caseNumber)?.handoff).toBeUndefined();
      store.updateRemoval(request, "pending_verification");
      expect(store.removalResult(request)).toMatchObject({ operation, reason: "deletion_unverified", caseNumber: query.caseNumber });
      let approve = false;
      const server = { elicitInput: async ({message}: {message: string}) =>
        ({ action: !message.includes("補記") || approve ? "accept" : "decline" }) } as unknown as Server;
      const signal = new AbortController().signal;
      queryConnection(server).query = async () => ({
        ...await executeQuery(store, query, async () => empty, unexpected), source: "portal",
      });
      const check = async () => (await callQuery(server, true, query, 1, signal)).structuredContent!;
      const offer = await check();
      expect(offer).toMatchObject({ operation, coverage: { listComplete: true, matchCount: 0, checkedProgress: statuses } });
      const apply = async (ticket: unknown) => (await callRemoval(server, true, "bbgu_cancel",
        { caseNumber: query.caseNumber, manualDeletionId: ticket, confirmRecheck: true },
        2, signal, () => new CaseStore(file))).structuredContent?.status;
      expect(await apply(offer.manualDeletionId)).toBe("not_applied");
      expect(store.read(id)?.progress).toBe("未送審");
      approve = true;
      const ticket = (await check()).manualDeletionId;
      expect(await apply(ticket)).toBe("deletion_verified");
      expect(await apply(ticket)).toBe("needs_verification");
      expect(store.removalResult(request)).toMatchObject({
        status: operation === "change" ? "removed_registration_pending" : "deleted", launchId: undefined,
      });
      expect(store.findOpenRegistrations(intervals)).toEqual([]);
      expect(store.read(id)?.events.filter(e => e.result === "rechecked:已刪除")).toHaveLength(1);
    } finally { store.close(); }
  });
}

test("a later handoff or changed receipt invalidates prior deletion evidence", async ({}, info) => {
  const store = new CaseStore(info.outputPath("db"));
  try {
    const id = seed(store);
    const first = crypto.randomUUID();
    const second = crypto.randomUUID();
    store.beginRemoval(first);
    store.bindDraftHandoff(first, "cancel", id, query.caseNumber);
    store.updateRemoval(first, "pending_verification");
    const check = await executeQuery(store, query, async () => empty, unexpected);
    if (!("draft" in check) || !check.draft) throw Error("missing draft");
    store.beginRemoval(second);
    store.bindDraftHandoff(second, "change", id, query.caseNumber);
    store.updateRemoval(second, "pending_verification");
    expect(() => store.recordManualDeletion(check.draft!)).toThrow("case_identity_conflict");
    const latest = store.deletionCandidate(id, query.caseNumber)!;
    store.updateRemoval(second, "approved_locked");
    expect(() => store.recordManualDeletion(latest)).toThrow("case_identity_conflict");
    expect(store.read(id)?.progress).toBe("未送審");
  } finally { store.close(); }
});

for (const operation of ["cancel", "change"] as const) {
  test("only the cancelled withdrawal is closed after fresh proof: " + operation, async ({}, info) => {
    const file = info.outputPath("db");
    const store = new CaseStore(file);
    const requestId = crypto.randomUUID();
    const other = crypto.randomUUID();
    const row = { caseNumber: query.caseNumber, progress: "審核中", submittedDate: "2026-12-01" };
    const id = store.adoptCase(row, intervals, ["甲", "乙"], "user");
    try {
      for (const request of [requestId, other]) {
        store.beginRemoval(request);
        store.bindWithdrawal(request, operation, id);
        store.updateRemoval(request, "pending_verification");
      }
      const server = { elicitInput: async () => ({ action: "accept" }) } as unknown as Server;
      let complete = false;
      queryConnection(server).query = async () => ({
        source: "portal", status: "ok", incompleteList: !complete,
        cases: [{ ...row, localId: id, intervals, verification: "known", progressVerified: true }],
      });
      const lookup = (cancelledWithdrawalRequestId?: string) => callQuery(server, true, {
        ...query, forceRefresh: true, cancelledWithdrawalRequestId,
      }, 1, new AbortController().signal, undefined, undefined, () => new CaseStore(file));
      await lookup(requestId);
      complete = true;
      await lookup();
      expect(store.removalResult(requestId).status).toBe("pending_verification");
      expect(store.confirmCancelledWithdrawal(requestId, id, row.caseNumber, "2026-12-02")).toBe(false);
      expect((await lookup(requestId)).structuredContent?.status).toBe("ok");
    } finally { store.close(); }
    const reopened = new CaseStore(file);
    try {
      expect(reopened.removalResult(requestId)).toMatchObject({ status: "not_applied", operation });
      expect(reopened.removalResult(other).status).toBe("pending_verification");
      expect(reopened.findByNumber(row.caseNumber)).toMatchObject(row);
    } finally { reopened.close(); }
  });
}
