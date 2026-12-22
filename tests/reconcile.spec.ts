import { expect, test } from "@playwright/test";
import { CaseStore, type VerifiedCase } from "../src/records/store";
import { checkRegistrationWithSessionInUse } from "../src/workflows/register-command";
import { registrationListEvidence } from "../src/workflows/case-query";
import { submittedRegistrationProgress, type RegistrationSearch } from "../src/workflows/check-shifts";
import { reconcileRegistration, recordLocalRegistration } from "../src/workflows/reconcile";
import { parseRegistration, parseSubmittedIntervals, resolveRegistration, runRegistration } from "../src/workflows/register";
import { shifts, visit } from "./register-fixture";

const clock = () => new Date("2026-12-01T10:00:00Z");
const prepared = [shifts[2], shifts[3]];
const receipt: VerifiedCase = {
  caseNumber: "DEMO-10", category: "register", progress: "審核中", submittedDate: "2026-12-01",
  actual: [{ ...shifts[2], startAt: "2026-12-05T09:30" }, shifts[3]],
};

test("a verified receipt keeps the human edit and the original shift setting", async ({}, info) => {
  const store = new CaseStore(info.outputPath("cases.sqlite"), clock);
  try {
    store.saveInstitution({ code: "A", name: "甲機構", aliases: [], city: "臺北市", district: "中正區", category: "醫事機構" });
    store.saveInstitutionShift("A", { name: "早班", aliases: ["早"], startTime: "09:00", endTime: "12:00" });
    const groups = await resolveRegistration(parseRegistration([visit("A", [shifts[2]]), visit("B", [shifts[3]])]),
      store, async () => { throw Error("unexpected institution lookup"); });
    let platformReceipt: VerifiedCase | undefined;
    const [result] = await runRegistration(store, groups, {
      search: async () => ({ complete: true, cases: [] }),
      prepare: async () => receipt.caseNumber,
      review: async () => { platformReceipt = receipt; },
      recover: localId => reconcileRegistration(store, localId,
        async () => { throw Error("unexpected search"); }, { receipt: platformReceipt }),
    });
    expect(result.status).toBe("submitted");
    expect(store.read(result.localId!)).toMatchObject({ state: "submitted", prefill: prepared, actual: receipt.actual });
    expect(store.findInstitutionShifts("A", "早")).toMatchObject([{ startTime: "09:00", endTime: "12:00" }]);
  } finally { store.close(); }
});

test("only a unique and verified case can settle an interrupted preview after restart", async ({}, info) => {
  const file = info.outputPath("cases.sqlite");
  const initial = new CaseStore(file, clock);
  const localId = initial.prepare("register", prepared);
  initial.mark(localId, "ready_for_review");
  initial.close();
  const store = new CaseStore(file, clock);
  try {
    const candidate = { ...receipt, actual: prepared };
    for (const result of [
      { complete: true, cases: [] },
      { complete: true, cases: [{ ...candidate, progress: "未送審" }] },
      { complete: true, cases: [{ ...candidate, actual: undefined }] },
      { complete: false, cases: [candidate] },
      { complete: true, cases: [candidate, { ...candidate, caseNumber: "DEMO-11" }] },
    ]) {
      expect(await reconcileRegistration(store, localId, async () => result, { markPending: true })).toBe("pending_verification");
      expect(store.read(localId)).toMatchObject({ state: "pending_verification", caseNumber: null, actual: [] });
    }
    expect(await reconcileRegistration(store, localId, async () => ({ complete: true, cases: [candidate] }))).toBe("submitted");
    expect(store.read(localId)).toMatchObject({ state: "submitted", actual: prepared });
    expect(store.findByNumber(candidate.caseNumber)?.localId).toBe(localId);
  } finally { store.close(); }
});

test("reconciliation looks up all prepared institutions and dates in one search", async ({}, info) => {
  const store = new CaseStore(info.outputPath("cases.sqlite"), clock);
  try {
    const day06 = { ...prepared[1], startAt: "2026-12-06T12:00", endAt: "2026-12-06T15:00" };
    const localId = store.prepare("register", [prepared[0], day06]);
    const queries: RegistrationSearch[] = [];
    await expect(reconcileRegistration(store, localId, async query => {
      queries.push(query);
      return { complete: true, cases: [] };
    })).resolves.toBe("pending_verification");
    expect(queries).toEqual([{ dates: { from: "2026-12-05", to: "2026-12-06" },
      progress: submittedRegistrationProgress }]);
  } finally { store.close(); }
});

test("an exact platform case lookup can reuse a previously verified external case without duplicating it", async ({}, info) => {
  const store = new CaseStore(info.outputPath("cases.sqlite"), clock);
  try {
    const localId = store.prepare("register", prepared);
    const canonical = store.syncSubmitted(receipt);
    const results = { total: 1, cases: [{ caseNumber: receipt.caseNumber, progress: "審核中", rocSubmittedDate: "1151201" }] };
    expect(await reconcileRegistration(store, localId, async query => {
      expect(query.caseNumber).toBe(receipt.caseNumber);
      return registrationListEvidence(store, results);
    }, { caseNumber: receipt.caseNumber })).toBe("submitted");
    expect(store.read(localId)).toMatchObject({ state: "submitted", prefill: prepared, actual: receipt.actual });
    expect(store.findByNumber(receipt.caseNumber)?.localId).toBe(canonical);
    expect(store.matchingRegistrations({ localId }).map(r => r.localId)).toEqual([canonical]);
    expect(store.matchingCases("register", { localId }).map(r => r.localId)).toEqual([canonical]);
    expect(store.findOpenRegistrations(prepared)).toEqual([]);
  } finally { store.close(); }
});

test("human-confirmed final times are recorded locally after restart without replacing saved evidence", ({}, info) => {
  const file = info.outputPath("cases.sqlite");
  const initial = new CaseStore(file, clock);
  const localId = initial.prepare("register", prepared);
  initial.mark(localId, "ready_for_review");
  initial.mark(localId, "pending_verification");
  initial.saveInstitution({ code: "A", name: "甲機構", aliases: [], city: "臺北市", district: "中正區", category: "醫事機構" });
  initial.saveInstitutionShift("A", { name: "早班", aliases: [], startTime: "09:00", endTime: "12:00" });
  initial.close();
  const store = new CaseStore(file, clock);
  try {
    const confirmedActual = parseSubmittedIntervals([visit("A", [receipt.actual[0]]), visit("B", [receipt.actual[1]])]);
    const confirmed = { ...receipt, actual: confirmedActual };
    expect(() => recordLocalRegistration(store, localId, { ...confirmed, progress: "未送審" })).toThrow("invalid_submitted_progress");
    expect(() => recordLocalRegistration(store, localId, { ...confirmed, submittedDate: "2026-11-30" })).toThrow("invalid_submitted_date");
    recordLocalRegistration(store, localId, confirmed);
    const recorded = store.read(localId);
    expect(recorded).toMatchObject({ state: "submitted", caseNumber: receipt.caseNumber, progress: "審核中",
      prefill: prepared, actual: receipt.actual });
    recordLocalRegistration(store, localId, confirmed);
    expect(() => recordLocalRegistration(store, localId, { ...confirmed, caseNumber: "OTHER" })).toThrow("case_identity_conflict");
    expect(() => recordLocalRegistration(store, localId, { ...confirmed, actual: prepared })).toThrow("case_identity_conflict");
    expect(store.read(localId)).toEqual(recorded);
    expect(store.findInstitutionShifts("A", "早班")).toMatchObject([{ startTime: "09:00", endTime: "12:00" }]);
  } finally { store.close(); }
});

test("a submitted form file requires one application with codes and explicit times", () => {
  expect(() => parseSubmittedIntervals([{ ...visit("A", [shifts[2]]), code: undefined }])).toThrow("invalid_submitted_visits");
  expect(() => parseSubmittedIntervals([{ ...visit("A", [shifts[2]]), times: [
    { date: "2026-12-05", shift: "早班" },
  ] }])).toThrow("invalid_submitted_visits");
  expect(() => parseSubmittedIntervals({ groups: [[visit("A", [shifts[2]])], [visit("B", [shifts[3]])]] }))
    .toThrow("invalid_submitted_visits");
});

test("a separate SQLite connection checks an in-flight registration and close or timeout never fills a second copy", async ({}, info) => {
  const file = info.outputPath("cases.sqlite");
  const first = new CaseStore(file, clock);
  const second = new CaseStore(file, clock);
  try {
    const groups = await resolveRegistration(parseRegistration([visit("A", [shifts[2]])]), first, async () => "A");
    const search = async () => ({ complete: true, cases: [] });
    const entered = Promise.withResolvers<string>();
    const finish = Promise.withResolvers<void>();
    const prepare = runRegistration(first, groups, {
      search,
      prepare: async (_visits, localId) => { entered.resolve(localId); await finish.promise; return null; },
      review: async () => { throw Error("TimeoutError"); },
      recover: id => reconcileRegistration(first, id, search, { markPending: true }),
    });
    const localId = await entered.promise;
    const busy = await checkRegistrationWithSessionInUse(second, { input: parseRegistration([visit("A", [shifts[2]])]) });
    expect(busy).toEqual([{ localId, status: "pending_verification" }]);
    let lookedUp = false;
    const [concurrent] = await runRegistration(second, groups, {
      search,
      prepare: async () => { throw Error("duplicate fill"); },
      recover: id => reconcileRegistration(second, id, async () => { lookedUp = true; return search(); }),
    });
    expect(concurrent).toMatchObject({ localId, status: "pending_verification" });
    expect(lookedUp).toBe(true);
    expect(second.read(localId)?.state).toBe("prepared");
    finish.resolve();
    expect(await prepare).toMatchObject([{ localId, status: "pending_verification" }]);
    expect(second.read(localId)?.events.map(event => event.result)).toEqual([
      "prepared", "ready_for_review", "pending_verification",
    ]);
    const [retry] = await runRegistration(second, groups, {
      search,
      prepare: async () => { throw Error("duplicate fill"); },
      recover: id => reconcileRegistration(second, id, async () => { throw Error("browser closed"); }, { markPending: true }),
    });
    expect(retry).toMatchObject({ localId, status: "pending_verification" });
    expect(second.findOpenRegistrations([shifts[2]])).toEqual([localId]);
  } finally { first.close(); second.close(); }
});

test("a completed claim during a concurrent precheck invalidates the older clearance", async ({}, info) => {
  const file = info.outputPath("cases.sqlite");
  const first = new CaseStore(file, clock);
  const second = new CaseStore(file, clock);
  try {
    const olderCoverage = Promise.withResolvers<{ complete: boolean; cases: VerifiedCase[] }>();
    const checking = Promise.withResolvers<void>();
    const groups = await resolveRegistration(parseRegistration([visit("A", [shifts[2]])]), first, async () => "A");
    const slow = runRegistration(second, groups, {
      search: async () => { checking.resolve(); return olderCoverage.promise; },
      prepare: async () => { throw Error("stale coverage opened a duplicate"); },
      recover: id => reconcileRegistration(second, id, async () => ({ complete: false, cases: [] })),
    });
    await checking.promise;
    const [fast] = await runRegistration(first, groups, {
      search: async () => ({ complete: true, cases: [] }),
      prepare: async () => receipt.caseNumber,
      review: async () => {},
      recover: id => reconcileRegistration(first, id, async () => ({ complete: false, cases: [] }),
        { receipt: { ...receipt, actual: [shifts[2]] } }),
    });
    expect(fast.status).toBe("submitted");
    olderCoverage.resolve({ complete: true, cases: [] });
    expect(await slow).toMatchObject([{ status: "submitted", localId: fast.localId }]);
  } finally { first.close(); second.close(); }
});
