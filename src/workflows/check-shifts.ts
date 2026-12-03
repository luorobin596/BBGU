import type { Interval, VerifiedCase } from "../records/store.js";

export const activeRegistrationProgress = ["審核中", "已核准"];
export const submittedRegistrationProgress = [...activeRegistrationProgress, "不核准", "退回", "註銷", "申請撤案"];

export type RegistrationCase = Pick<VerifiedCase, "caseNumber" | "progress" | "submittedDate"> & { actual?: Interval[] };
export type RegistrationSearch = {
  caseNumber?: string;
  dates?: { from: string; to: string };
  institutionCode?: string;
  progress: string[];
};
export type SearchRegistrations = (query: RegistrationSearch) => Promise<{ complete: boolean; cases: RegistrationCase[] }>;
export type ShiftCheck = "duplicate" | "overlap" | "clear" | "pending_verification";

export function shiftSearch(interval: Interval): RegistrationSearch {
  return {
    institutionCode: interval.institutionCode,
    dates: { from: interval.startAt.slice(0, 10), to: interval.endAt.slice(0, 10) },
    progress: activeRegistrationProgress,
  };
}

export function sameShift(first: Interval, second: Interval) {
  return first.institutionCode === second.institutionCode && first.startAt === second.startAt && first.endAt === second.endAt;
}

export async function checkShifts(intervals: Interval[], search: SearchRegistrations): Promise<ShiftCheck[]> {
  const coverage = new Map<string, Awaited<ReturnType<SearchRegistrations>>>();
  const result: ShiftCheck[] = [];
  for (const interval of intervals) {
    const query = shiftSearch(interval);
    const key = JSON.stringify(query);
    let report = coverage.get(key);
    if (!report) {
      report = await search(query).catch(() => ({ complete: false, cases: [] }));
      coverage.set(key, report);
    }
    const cases = report.cases.filter(record => activeRegistrationProgress.includes(record.progress));
    const comparable = cases.flatMap(record => record.actual ?? []);
    if (comparable.some(existing => sameShift(existing, interval))) result.push("duplicate");
    else if (comparable.some(existing => existing.institutionCode === interval.institutionCode &&
        existing.startAt < interval.endAt && existing.endAt > interval.startAt)) result.push("overlap");
    else if (!report.complete || cases.some(record => !record.actual?.length)) result.push("pending_verification");
    else result.push("clear");
  }
  return result;
}
