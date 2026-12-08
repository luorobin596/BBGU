import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { expect, test } from "@playwright/test";
import { CaseStore } from "../src/records/store";

test("a launch preserves approved input independently of later submitted times", ({}, info) => {
  const file = info.outputPath("records.sqlite");
  const localId = randomUUID();
  const input = JSON.stringify([[{ name: "虛構機構", times: [{ startDate: "2027-12-05", startTime: "1730",
    endDate: "2027-12-05", endTime: "2130" }] }]]);
  const store = new CaseStore(file);
  try {
    const grant = store.registerLaunches.begin(localId, input, Date.now() + 60_000)!;
    expect(store.registerLaunches.receipt(localId).status).toBe("no_committed_result");
    expect(store.registerLaunches.accept({ ...grant, input: "[]" })).toBe(false);
    expect(store.registerLaunches.accept(grant)).toBe(true);
    expect(store.registerLaunches.accept(grant)).toBe(false);
    expect(store.registerLaunches.begin(localId, input, Date.now() + 60_000)).toBeUndefined();
    expect(store.registerLaunches.receipt(localId, "[]").status).toBe("request_mismatch");
    expect(store.listFrequentInstitutionCodes()).toEqual([]);
  } finally {
    store.close();
  }
  const reopened = new CaseStore(file);
  try {
    expect(reopened.registerLaunches.receipt(localId)).toEqual({ status: "accepted", localId });
    const interval = { institutionCode: "A", startAt: "2027-12-05T17:30", endAt: "2027-12-05T21:30" };
    const { localId: caseId } = reopened.claimRegistration([interval], 0, { localId, groupIndex: 0 });
    const actual = [{ ...interval, endAt: "2027-12-05T21:00" }];
    reopened.syncSubmitted({ caseNumber: "DEMO-001", category: "register", progress: "審核中",
      submittedDate: "2027-12-05", actual }, caseId);
    expect(reopened.read(caseId!)?.actual).toEqual(actual);
    const db = new DatabaseSync(file, { readOnly: true });
    try {
      expect(db.prepare("SELECT input FROM register_launches WHERE localId=?").get(localId)?.input).toBe(input);
      expect(db.prepare("SELECT caseId FROM register_launch_cases WHERE launchId=?").get(localId)?.caseId).toBe(caseId);
    } finally {
      db.close();
    }
  } finally {
    reopened.close();
  }
});

test("expired and revoked grants cannot persist an application", ({}, info) => {
  const store = new CaseStore(info.outputPath("records.sqlite"));
  try {
    const expired = store.registerLaunches.begin(randomUUID(), "[]", 0)!;
    const revoked = store.registerLaunches.begin(randomUUID(), "[]", Date.now() + 60_000)!;
    store.registerLaunches.revoke(revoked.localId);
    expect(store.registerLaunches.accept(expired)).toBe(false);
    expect(store.registerLaunches.accept(revoked)).toBe(false);
    expect(store.registerLaunches.receipt(revoked.localId).status).toBe("no_committed_result");
  } finally {
    store.close();
  }
});
