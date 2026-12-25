import { test, expect } from "@playwright/test";
import { request } from "../src/shared/protocol";
import { executeQuery } from "../src/workflows/query-command";
import { CaseStore } from "../src/records/store";
import { beginSearch, confirmAdoption } from "../src/mcp/tools/adoption";

const shift = { institutionCode: "DEMO", startAt: "2026-12-28T09:00", endAt: "2026-12-28T10:00" };
const adopt = { category: "register", caseNumber: "COMPARE", intent: "adopt", adoptIntervals: [shift] } as const;
test("IPC rejects invalid adoption and mixed intents", () => {
  for (const patch of [{ intent: "discover" }, { intent: "status" }, { adoptIntervals: [] },
    { adoptIntervals: Array(101).fill(shift) }, { adoptIntervals: [{ ...shift, endAt: shift.startAt }] },
    { caseNumber: undefined }, { extra: "unexpected" }])
    expect(() => request("case-query", { ...adopt, ...patch })).toThrow();
});

test("declining MCP adoption stops the write and consumes the offer", async ({}, info) => {
  let prompt = "";
  const server = { elicitInput: async ({ message }: { message: string }) => { prompt = message; return { action: "decline" }; } } as any;
  const candidateId = offer(server);
  const run = () => confirmAdoption(server, { ...adopt, adoptIntervals: [shift], candidateId, institutionNames: ["甲"] },
    1, new AbortController().signal, () => new CaseStore(info.outputPath("fixture.sqlite")));
  expect((await run()).structuredContent).toEqual({ status: "not_applied" });
  expect(prompt).toContain("COMPARE");
  expect(prompt).toContain("本人確認");
  expect((await run()).structuredContent?.status).toBe("needs_verification");
});

test("discovery and mismatched details never adopt, exact match saves once", async ({}, info) => {
  const store = new CaseStore(info.outputPath("fixture.sqlite"));
  const search = async () => ({ total: 1, cases: [{ caseNumber: "COMPARE", progress: "未送審", rocSubmittedDate: null }] });
  const input = { ...adopt, adoptIntervals: [shift] };
  try {
    await executeQuery(store, { category: "register", intent: "discover", progress: ["未送審"],
      dates: { from: "2026-12-28", to: "2026-12-28" } }, search, async () => [shift]);
    expect(store.findByNumber("COMPARE")).toBeFalsy();
    for (const details of [[], [{ ...shift, institutionCode: "OTHER" }], [{ ...shift, endAt: "2026-12-28T11:00" }]]) {
      await executeQuery(store, input, search, async () => details);
      expect(store.findByNumber("COMPARE")).toBeFalsy();
    }
    await executeQuery(store, input, search, async () => [shift]);
    const saved = store.findByNumber("COMPARE");
    expect(saved?.prefill).toEqual([shift]);
    expect(saved?.actual).toEqual([]);
    expect(saved?.submittedDate).toBeNull();
    await executeQuery(store, input, search, async () => [shift]);
    expect(store.findByNumber("COMPARE")).toEqual(saved);
    store.saveInstitution({ code: "DEMO", name: "甲", city: "甲市", district: "甲區", category: "醫事機構", aliases: [] });
    await expect(executeQuery(store, { category: "register", caseNumber: "COMPARE", institutionCode: "DEMO", institutionName: "乙" },
      async () => { throw Error("unexpected portal"); }, async () => [])).rejects.toThrow("institution_conflict");
  } finally { store.close(); }
});

const row = { caseNumber: "COMPARE", progress: "未送審", submittedDate: null };
function offer(server: any, intervals = [] as typeof shift[]) {
  const candidate = beginSearch(server)({ ...row, intervals, verification: intervals.length ? "candidate" : "incomplete" });
  if (!("candidateId" in candidate)) throw Error("missing candidate");
  return candidate.candidateId;
}

test("bind only the selected preview, keep user evidence until exact platform confirmation", async ({}, info) => {
  const open = () => new CaseStore(info.outputPath("fixture.sqlite"));
  const store = open();
  try {
    const first = store.prepare("register", [shift]);
    const second = store.prepare("register", [shift]);
    const server = { elicitInput: async () => ({ action: "accept" }) } as any;
    const id = offer(server);
    const run = (candidateId: string, bindLocalId?: string) => confirmAdoption(server,
      { candidateId, caseNumber: row.caseNumber, adoptIntervals: [shift], institutionNames: ["甲"], bindLocalId },
      1, new AbortController().signal, open);
    expect((await run(id)).structuredContent?.matches).toHaveLength(2);
    expect((await run(id,second)).structuredContent?.status).toBe("adopted");
    expect(store.read(first)?.caseNumber).toBeNull();
    expect(store.read(second)?.detailSource).toBe("user");
    expect((await run(offer(server))).structuredContent?.status).toBe("already_managed");
    const query = (details: typeof shift[]) => executeQuery(store, { category: "register", intent: "discover",
      dates: { from: "2026-12-28", to: "2026-12-28" } },
      async () => ({ total: 1, cases: [{ ...row, rocSubmittedDate: null }] }), async () => details);
    expect((await query([])).cases[0].detailSource).toBe("user");
    const changed = [{ ...shift, endAt: "2026-12-28T11:00" }];
    expect((await query(changed)).cases[0].portalIntervals).toEqual(changed);
    expect(store.read(second)?.prefill).toEqual([shift]);
    expect((await query([shift])).cases[0].detailSource).toBe("platform");
  } finally { store.close(); }
});

test("expired or mismatched offers never write", async ({}, info) => {
  const server = { elicitInput: async () => ({ action: "accept" }) } as any;
  const open = () => new CaseStore(info.outputPath("fixture.sqlite"));
  const run = (candidateId: string) => confirmAdoption(server, { candidateId, caseNumber: "COMPARE",
    adoptIntervals: [shift], institutionNames: ["甲"] }, 1, new AbortController().signal, open);
  const expired = offer(server);
  const now = Date.now;
  try {
    Date.now = () => now() + 610000;
    expect((await run(expired)).structuredContent?.status).toBe("needs_verification");
  } finally { Date.now = now; }
  expect((await run(offer(server,[{ ...shift, institutionCode: "OTHER" }]))).structuredContent?.status).toBe("needs_confirmation");
  const store = open();
  try { expect(store.findByNumber("COMPARE")).toBeFalsy(); } finally { store.close(); }
});

test("new user-confirmed draft retains its intervals after a summary-only status change", async ({}, info) => {
  const open = () => new CaseStore(info.outputPath("fixture.sqlite"));
  const server = { elicitInput: async () => ({ action: "accept" }) } as any;
  const result = await confirmAdoption(server, { candidateId: offer(server), caseNumber: "COMPARE",
    adoptIntervals: [shift], institutionNames: ["甲"] }, 1, new AbortController().signal, open);
  expect(result.structuredContent?.status).toBe("adopted");
  const store = open();
  try {
    await executeQuery(store, { category: "register", caseNumber: "COMPARE", intent: "status", progress: ["審核中"] },
      async () => ({ total: 1, cases: [{ caseNumber: "COMPARE", progress: "審核中", rocSubmittedDate: "1151228" }] }), async () => []);
    expect(store.findByNumber("COMPARE")).toMatchObject({ progress: "審核中", submittedDate: "2026-12-28",
      detailSource: "user", prefill: [shift], actual: [], institutionNames: ["甲"] });
  } finally { store.close(); }
});

test("bound status never opens details and persists the list result on the same user-confirmed case", async ({}, info) => {
  const open = () => new CaseStore(info.outputPath("status.sqlite"));
  const store = open();
  const id = store.adoptCase(row, [shift], ["甲"], "user");
  const calls: string[][] = [];
  let reads = 0;
  try {
    const reply = await executeQuery(store, { category: "register", caseNumber: row.caseNumber, intent: "status", forceRefresh: true },
      async q => {
        expect(q.caseNumber).toBe(row.caseNumber);
        calls.push(q.progress);
        return q.progress[0] === "未送審" ? { total: 0, cases: [] } :
          { total: 1, cases: [{ caseNumber: row.caseNumber, progress: "審核中", rocSubmittedDate: "1151225" }] };
      }, async () => {
        reads++;
        throw Object.assign(Error("unexpected detail read"), { name: "TimeoutError" });
      });
    expect(reads).toBe(0);
    expect(calls).toEqual([["未送審"], ["審核中"]]);
    expect(reply).toMatchObject({ status: "ok", cases: [{ localId: id, progressVerified: true,
      progress: "審核中", submittedDate: "2026-12-25", intervals: [shift], detailSource: "user" }] });
  } finally { store.close(); }
  const reopened = open();
  try {
    expect(reopened.matchingRegistrations({ caseNumber: row.caseNumber })).toMatchObject([{
      localId: id, progress: "審核中", submittedDate: "2026-12-25", detailSource: "user",
      prefill: [shift], actual: [], institutionNames: ["甲"], lastCheckedAt: expect.any(String),
    }]);
  } finally { reopened.close(); }
});
