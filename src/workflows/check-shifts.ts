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

export function shiftSearch(intervals: Interval[], progress = activeRegistrationProgress): RegistrationSearch | undefined {
  const first = intervals[0];
  if (!first) return undefined;
  let from = first.startAt.slice(0, 10);
  let to = first.endAt.slice(0, 10);
  let institutionCode: string | undefined = first.institutionCode;
  for (const interval of intervals) {
    const startDay = interval.startAt.slice(0, 10);
    const endDay = interval.endAt.slice(0, 10);
    if (startDay < from) from = startDay;
    if (endDay > to) to = endDay;
    if (interval.institutionCode !== institutionCode) institutionCode = undefined;
  }
  return institutionCode ? { institutionCode, dates: { from, to }, progress } : { dates: { from, to }, progress };
}

export function sameShift(first: Interval, second: Interval) {
  return first.institutionCode === second.institutionCode && first.startAt === second.startAt && first.endAt === second.endAt;
}

export async function checkShifts(intervals: Interval[], search: SearchRegistrations): Promise<ShiftCheck[]> {
  const query = shiftSearch(intervals);
  if (!query) return [];
  const report = await search(query).catch(() => ({ complete: false, cases: [] }));
  const cases = report.cases.filter(record => activeRegistrationProgress.includes(record.progress));
  const comparable = cases.flatMap(record => record.actual ?? []);
  const uncertain = !report.complete || cases.some(record => !record.actual?.length);
  return intervals.map(interval => {
    if (comparable.some(existing => sameShift(existing, interval))) return "duplicate";
    if (comparable.some(existing => existing.institutionCode === interval.institutionCode &&
        existing.startAt < interval.endAt && existing.endAt > interval.startAt)) return "overlap";
    return uncertain ? "pending_verification" : "clear";
  });
}
