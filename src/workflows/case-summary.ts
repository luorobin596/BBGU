import type { CaseStore, Interval } from "../records/store.js";

export type RegistrationRecord = NonNullable<ReturnType<CaseStore["read"]>>;
export type Summary = { progressVerified?: true; localId?: string; caseNumber: string | null; progress: string; submittedDate: string | null;
  intervals: Interval[]; detailSource?: "user" | "platform" | "local"; institutionNames?: (string | null)[]; portalIntervals?: Interval[]; verification: "known" | "candidate" | "incomplete" };

export function caseSummary(store: CaseStore, record: RegistrationRecord): Summary {
  const intervals = record.actual.length ? record.actual : record.prefill;
  const local = !record.detailSource && record.category === "register" && record.prefill.length > 0;
  const names = intervals.map((shift, index) => {
    if (shift.location) return shift.location.name;
    if (record.institutionNames?.[index]) return record.institutionNames[index];
    if (!local) return null;
    const matches = [...new Set(store.previewNames(record.localId, shift))];
    if (matches.length > 1) return null;
    return matches[0] ?? null;
  });
  return { localId: record.localId, caseNumber: record.caseNumber, progress: record.progress ?? "待確認",
    submittedDate: record.submittedDate, intervals,
    ...(local ? { detailSource: "local" as const } : record.detailSource ? { detailSource: record.detailSource } : {}),
    ...(names?.some(Boolean) ? { institutionNames: names } : {}),
    verification: record.actual.length || record.detailSource ? "known" : "incomplete" };
}
