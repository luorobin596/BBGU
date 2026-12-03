import { expect, test } from "@playwright/test";
import { checkShifts } from "../src/workflows/check-shifts";
import { CaseStore } from "../src/records/store";
import { registrationListEvidence } from "../src/workflows/case-query";
import { existingCases, shifts } from "./register-fixture";

test("classifies five shifts by institution, overlap and active status", async () => {
  const result = await checkShifts(shifts, async () => ({ complete: true, cases: existingCases }));
  expect(result).toEqual(["duplicate", "overlap", "clear", "clear", "duplicate"]);
});

test("a real single-page summary preserves uncertainty for unverified rows or truncated coverage", async ({}, info) => {
  const store = new CaseStore(info.outputPath("cases.sqlite"));
  try {
    store.syncSubmitted(existingCases[0]);
    const known = { caseNumber: existingCases[0].caseNumber, progress: "已核准", rocSubmittedDate: "1151201" };
    const unknown = { ...known, caseNumber: "DEMO-UNKNOWN" };
    const statuses = (cases: typeof known[], total: number) =>
      checkShifts([shifts[0], shifts[2]], async () => registrationListEvidence(store, { cases, total }));
    await expect(statuses([known], 1)).resolves.toEqual(["duplicate", "clear"]);
    await expect(statuses([known], 2)).resolves.toEqual(["duplicate", "pending_verification"]);
    await expect(statuses([known, unknown], 2)).resolves.toEqual(["duplicate", "pending_verification"]);
    await expect(statuses([known, known], 2)).resolves.toEqual(["duplicate", "pending_verification"]);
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
