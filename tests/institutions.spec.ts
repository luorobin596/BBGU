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

  const reopened = new CaseStore(file);
  try {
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

test("counts distinct support days across the Taipei midnight and 60-day boundaries", ({}, info) => {
  let now = new Date("2026-12-01T16:00:00.000Z"); // December 2 in Taiwan.
  const file = join(info.outputDir, "records.sqlite");
  const store = new CaseStore(file, () => now);
  try {
    const days = ["2026-10-05", "2026-10-06", "2026-10-07", "2026-12-01"];
    const submitted = registration("1", "2026-10-01",
      interval("A", "2026-10-03"), // 60 days before today.
      ...days.map(day => interval("A", day)),
      interval("A", "2026-12-01", "17:00", "19:00"));
    store.syncSubmitted(submitted);
    store.syncSubmitted(submitted);
    expect(store.listFrequentInstitutionCodes()).toEqual([]);

    // December 2 is exactly 59 days after October 4.
    store.syncSubmitted({ ...submitted, actual: [...submitted.actual, interval("A", "2026-10-04")] });
    expect(store.listFrequentInstitutionCodes()).toEqual(["A"]);

    const future = ["2027-03-01", "2027-03-02", "2027-03-03", "2027-03-04", "2027-03-05"];
    const futureCase = registration("2", "2026-12-02", ...future.map(day => interval("B", day)));
    store.prepare("register", futureCase.actual);
    store.syncDraft(futureCase, futureCase.actual);
    store.syncSubmitted({ ...futureCase, category: "change", caseNumber: "change" });
    expect(store.listFrequentInstitutionCodes()).toEqual(["A"]);
    store.syncSubmitted(futureCase);
    expect(store.listFrequentInstitutionCodes()).toEqual(["A", "B"]);

    const fourDays = { institutionCode: "C", startAt: "2027-03-01T09:00", endAt: "2027-03-05T00:00" };
    const overnight = registration("overnight", "2026-12-02", fourDays, interval("C", "2027-04-30"));
    store.syncSubmitted(overnight);
    expect(store.listFrequentInstitutionCodes()).toEqual(["A", "B"]);
    store.syncSubmitted({ ...overnight, actual: [fourDays, interval("C", "2027-04-29")] });
    expect(store.listFrequentInstitutionCodes()).toEqual(["A", "B", "C"]);
  } finally { store.close(); }

  now = new Date("2028-01-01T00:00:00.000Z");
  const reopened = new CaseStore(file, () => now);
  try { expect(reopened.listFrequentInstitutionCodes()).toEqual(["A", "B", "C"]); }
  finally { reopened.close(); }
});

test("only a verified latest pair qualifies its common institutions after out-of-order import", ({}, info) => {
  const store = new CaseStore(join(info.outputDir, "records.sqlite"));
  try {
    const day = "2026-12-03";
    store.syncSubmitted(registration("latest", "2026-12-02", ...["A", "B", "D"].map(code => interval(code, day))));
    store.syncSubmitted(registration("older", "2026-11-29", interval("A", day)));
    const previous = registration("previous", "2026-12-01", ...["A", "B", "C"].map(code => interval(code, day)));
    store.syncSubmitted(previous);
    store.syncSubmitted(previous);
    expect(store.listFrequentInstitutionCodes()).toEqual([]);
    expect(() => store.recordVerifiedLatestRegistrations("older", "previous")).toThrow();
    expect(() => store.recordVerifiedLatestRegistrations("latest", "latest")).toThrow();
    expect(() => store.recordVerifiedLatestRegistrations("latest", "older")).toThrow();
    store.recordVerifiedLatestRegistrations("latest", "previous");
    expect(store.listFrequentInstitutionCodes()).toEqual(["A", "B"]);

    store.syncSubmitted(registration("new", "2026-12-03", interval("E", day)));
    store.recordVerifiedLatestRegistrations("new", "latest");
    expect(store.listFrequentInstitutionCodes()).toEqual(["A", "B"]);
  } finally { store.close(); }
});
