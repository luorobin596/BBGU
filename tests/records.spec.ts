import { test, expect } from "@playwright/test";
import { join } from "node:path";
import { CaseStore, type VerifiedCase } from "../src/records/store";

const interval = { institutionCode: "DEMO", startAt: "2026-12-01T17:30", endAt: "2026-12-01T21:30" };
const external: VerifiedCase = {
  caseNumber: "DEMO-001", category: "register", progress: "審核中",
  submittedDate: "2026-11-30", actual: [{ ...interval, endAt: "2026-12-01T21:00" }],
};

test("reopened case keeps its prefill, confirmed edits, and operation history", ({}, info) => {
  const file = join(info.outputDir, "records.sqlite");
  const first = new CaseStore(file);
  let id: string;
  try {
    id = first.prepare("register", [interval]);
    first.mark(id, "ready_for_review");
    first.mark(id, "pending_verification");
    expect(first.read(id)?.actual).toEqual([]);
  } finally { first.close(); }
  const reopened = new CaseStore(file);
  try {
    expect(reopened.syncSubmitted(external, id)).toBe(id);
    expect(reopened.syncSubmitted({ ...external, progress: "已核准" })).toBe(id);
    const saved = reopened.read(id)!;
    expect(saved).toMatchObject({ state: "submitted", progress: "已核准", prefill: [interval], actual: external.actual });
    expect(saved.events.map(e => e.result)).toEqual(["prepared", "ready_for_review", "pending_verification", "submitted", "submitted"]);
    expect(() => reopened.mark(id, "pending_verification")).toThrow();
  } finally { reopened.close(); }
});

test("failed multi-interval replacement rolls back all changes and retries once per case", ({}, info) => {
  const store = new CaseStore(join(info.outputDir, "db"));
  try {
    const id = store.syncSubmitted(external);
    const before = store.read(id);
    const revised = { ...external, progress: "已核准", actual: [interval, { ...interval, startAt: interval.endAt }] };
    expect(() => store.syncSubmitted(revised)).toThrow();
    expect(store.read(id)).toEqual(before);
    expect(store.syncSubmitted({ ...revised, actual: [interval, interval] })).toBe(id);
    expect(store.read(id)?.actual).toEqual([interval]);
    const draft = store.prepare("register", [interval]);
    expect(() => store.syncSubmitted(external, draft)).toThrow("case_identity_conflict");
    expect(store.read(draft)?.state).toBe("prepared");
  } finally { store.close(); }
});
