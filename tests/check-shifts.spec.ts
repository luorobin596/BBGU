import { expect, test } from "@playwright/test";
import { checkShifts, type RegistrationSearch } from "../src/workflows/check-shifts";
import { CaseStore } from "../src/records/store";
import { registrationListEvidence } from "../src/workflows/case-query";
import { existingCases, shifts } from "./register-fixture";

test("classifies five shifts by institution, overlap and active status", async () => {
  const queries: RegistrationSearch[] = [];
  const result = await checkShifts(shifts, async query => {
    queries.push(query);
    return { complete: true, cases: existingCases };
  });
  expect(queries).toEqual([{ dates: { from: "2026-12-03", to: "2026-12-06" }, progress: ["審核中", "已核准"] }]);
  expect(result).toEqual(["duplicate", "overlap", "clear", "clear", "duplicate"]);
});

test("one institution uses its code and the latest end day even when the input is out of order", async () => {
  const queries: RegistrationSearch[] = [];
  const overnight = { ...shifts[2], endAt: "2026-12-07T01:00" };
  expect(await checkShifts([overnight, shifts[0]], async query => {
    queries.push(query);
    return { complete: true, cases: [] };
  })).toEqual(["clear", "clear"]);
  expect(queries).toEqual([{ institutionCode: "A", dates: { from: "2026-12-03", to: "2026-12-07" },
    progress: ["審核中", "已核准"] }]);
});

test("a real single-page summary preserves uncertainty for unverified rows or truncated coverage", async ({}, info) => {
  const store = new CaseStore(info.outputPath("cases.sqlite"));
  try {
    store.syncSubmitted(existingCases[0]);
    const known = { caseNumber: existingCases[0].caseNumber, progress: "已核准", rocSubmittedDate: "1151201" };
    const unknown = { ...known, caseNumber: "DEMO-UNKNOWN" };
    const statuses = (cases: typeof known[], total: number) =>
      checkShifts([shifts[0], shifts[2]], async () => registrationListEvidence(store, { cases, total }));
    const preflight = (cases: typeof known[], total: number) =>
      checkShifts([shifts[0], shifts[2]], async () => registrationListEvidence(store, { cases, total }, "preflight"));
    await expect(statuses([known], 1)).resolves.toEqual(["duplicate", "clear"]);
    await expect(statuses([known], 2)).resolves.toEqual(["duplicate", "pending_verification"]);
    await expect(statuses([known, unknown], 2)).resolves.toEqual(["duplicate", "pending_verification"]);
    await expect(statuses([known, known], 2)).resolves.toEqual(["duplicate", "pending_verification"]);
    await expect(preflight([], 0)).resolves.toEqual(["clear", "clear"]);
    await expect(preflight([unknown], 1)).resolves.toEqual(["clear", "clear"]);
    await expect(preflight([known, unknown], 2)).resolves.toEqual(["duplicate", "clear"]);
    await expect(preflight([known, unknown], 3)).resolves.toEqual(["duplicate", "pending_verification"]);
    await expect(preflight([known, { ...known, rocSubmittedDate: "1151202" }], 2))
      .resolves.toEqual(["duplicate", "pending_verification"]);
  } finally { store.close(); }
});

test("reports all duplicates and retains uncertainty where evidence is missing", async () => {
  await expect(checkShifts([shifts[0], shifts[4]], async () => ({
    complete: true, cases: existingCases,
  }))).resolves.toEqual(["duplicate", "duplicate"]);
  await expect(checkShifts(shifts.slice(0, 3), async () => ({
    complete: false, cases: existingCases,
  }))).resolves.toEqual(["duplicate", "overlap", "pending_verification"]);
  await expect(checkShifts([shifts[2]], async () => ({
    complete: true, cases: [{ caseNumber: "UNKNOWN", progress: "已核准", submittedDate: "2026-12-01" }],
  }))).resolves.toEqual(["pending_verification"]);
});
