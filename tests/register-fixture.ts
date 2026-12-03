import type { Interval, VerifiedCase } from "../src/records/store";
import type { Visit } from "../src/browser/register";

const shift = (institutionCode: string, day: string, start: string, end: string): Interval => ({
  institutionCode, startAt: "2026-12-" + day + "T" + start, endAt: "2026-12-" + day + "T" + end,
});

export const shifts = [
  shift("A", "03", "09:00", "12:00"),
  shift("A", "04", "09:00", "12:00"),
  shift("A", "05", "09:00", "12:00"),
  shift("B", "05", "12:00", "15:00"),
  shift("A", "06", "09:00", "12:00"),
];

export const existingCases: VerifiedCase[] = [
  { caseNumber: "DEMO-01", category: "register", progress: "已核准", submittedDate: "2026-12-01",
    actual: [shifts[0], shift("A", "04", "11:00", "13:00"), shift("A", "05", "08:00", "09:00"), shift("B", "05", "09:00", "12:00")] },
  { caseNumber: "DEMO-02", category: "register", progress: "審核中", submittedDate: "2026-12-01", actual: [shifts[4]] },
  { caseNumber: "DEMO-03", category: "register", progress: "退回", submittedDate: "2026-12-01", actual: [shifts[2]] },
];

export function visit(code: string, intervals: Interval[]): Visit {
  return { code, name: code === "A" ? "甲機構" : "乙機構", times: intervals.map(interval => ({
    startDate: interval.startAt.slice(0, 10), startTime: interval.startAt.slice(11).replace(":", ""),
    endDate: interval.endAt.slice(0, 10), endTime: interval.endAt.slice(11).replace(":", ""),
  })) };
}
