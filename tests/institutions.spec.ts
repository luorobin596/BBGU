import { DatabaseSync } from "node:sqlite";
import { expect, test } from "@playwright/test";
import { join } from "node:path";
import { CaseStore, type Interval, type VerifiedCase } from "../src/records/store";

const interval = (institutionCode: string, day: string, start = "09:00", end = "12:00"): Interval =>
  ({ institutionCode, startAt: day + "T" + start, endAt: day + "T" + end });

function registration(caseNumber: string, submittedDate: string, ...actual: Interval[]): VerifiedCase {
  return { caseNumber, submittedDate, category: "register", progress: "審核中", actual };
}

test("institution and shift aliases survive reopening and a one-off change leaves the shift alone", ({}, info) => {
  const file = join(info.outputDir, "records.sqlite");
  const clinic = { code: "A", name: "示例診所", aliases: ["示例"], city: "臺北市", district: "中正區", category: "醫事機構" };
  const shift = { name: "早班", aliases: ["上午", "AM"], startTime: "09:00", endTime: "12:00" };
  const store = new CaseStore(file);
  try {
    store.saveInstitution(clinic);
    store.saveInstitution({ ...clinic, code: "B", name: "另一診所" });
    store.saveInstitutionShift("A", shift);
    store.saveInstitutionShift("B", { ...shift, startTime: "08:00" });
    const localId = store.prepare("register", [interval("A", "2026-12-02")]);
    store.syncSubmitted(registration("1", "2026-12-01", interval("A", "2026-12-02", "10:00")), localId);
    expect(store.read(localId)?.actual).toEqual([interval("A", "2026-12-02", "10:00")]);
  } finally { store.close(); }

  const legacy = new DatabaseSync(file);
  legacy.exec("CREATE TABLE frequent_institutions(institutionCode TEXT PRIMARY KEY); INSERT INTO frequent_institutions VALUES ('OLD')");
  legacy.close();
  const reopened = new CaseStore(file);
  try {
    expect(reopened.findByNumber("1")?.actual).toEqual([interval("A", "2026-12-02", "10:00")]);
    for (let i = 1; i <= 5; i++)
      reopened.syncSubmitted(registration("C" + i, "2026-12-01", interval("OLD", "2026-12-0" + i)));
    expect(reopened.findInstitutionByCode("OLD")).toBeUndefined();
    expect(reopened.findInstitutions("示例").map(row => row.code)).toEqual(["A", "B"]);
    expect(reopened.findInstitutions("示例診所")).toEqual([clinic]);
    expect(reopened.findInstitutionShifts("A", "上午")).toEqual([shift]);
    expect(reopened.findInstitutionShifts("B", "AM")[0].startTime).toBe("08:00");
    const revised = { ...shift, aliases: ["清晨"], startTime: "08:30" };
    reopened.saveInstitutionShift("A", revised);
    expect(reopened.findInstitutionShifts("A", "上午")).toEqual([]);
    expect(reopened.findInstitutionShifts("A", "清晨")).toEqual([revised]);
  } finally { reopened.close(); }
});
