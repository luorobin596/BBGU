import type { CaseStore, Category, Interval } from "../records/store.js";
import type { SearchRegistrations } from "./check-shifts.js";

interface Dates { from: string; to: string }
export interface Query {
  caseNumber?: string;
  dates?: Dates;
  category?: Category;
  institutionCode?: string;
  progress?: string[];
}
export interface PortalCase {
  caseNumber: string;
  category: Category;
  progress: string;
  rocSubmittedDate: string | null;
  intervals: Interval[];
}

// The portal reader yields each result page with its verified search coverage.
export interface ResultPage {
  cases: PortalCase[];
  coverage: "complete" | "partial" | "rejected";
  coveredDates?: Dates;
}
type ReadPages = (filter: Query) => AsyncIterable<ResultPage>;
type Summary = { localId: string; progress: string; submittedDate: string | null };
type CaseListRow = Pick<PortalCase, "caseNumber" | "progress" | "rocSubmittedDate">;

function overlaps(interval: Interval, dates: Dates) {
  return interval.startAt.slice(0, 10) <= dates.to && interval.endAt.slice(0, 10) >= dates.from;
}

function matches(filter: Query, row: Pick<PortalCase, "caseNumber" | "category" | "progress" | "intervals">) {
  if (filter.caseNumber && row.caseNumber !== filter.caseNumber) return false;
  if (filter.category && row.category !== filter.category) return false;
  if (filter.progress?.length && !filter.progress.includes(row.progress)) return false;
  if (!filter.dates && !filter.institutionCode) return true;
  return row.intervals.some(t => (!filter.institutionCode || t.institutionCode === filter.institutionCode) &&
    (!filter.dates || overlaps(t, filter.dates)));
}

function validDay(day: string) {
  const parsed = new Date(day);
  return /^\d{4}-\d\d-\d\d$/.test(day) && Number.isFinite(+parsed) && parsed.toISOString().startsWith(day);
}

export function portalSubmittedDate(value: string | null) {
  if (!value || !/^\d{7}$/.test(value)) throw Error("unknown_submitted_date");
  const day = (+value.slice(0, 3) + 1911) + "-" + value.slice(3, 5) + "-" + value.slice(5);
  if (!validDay(day)) throw Error("unknown_submitted_date");
  return day;
}

export function refreshCaseListProgress(store: CaseStore, category: Category, rows: CaseListRow[]) {
  const unique = new Map<string, CaseListRow | null>();
  for (const row of rows) unique.set(row.caseNumber, unique.has(row.caseNumber) ? null : row);
  const verified = [...unique.values()].flatMap(row => {
    if (!row?.caseNumber.trim() || !row.progress.trim() || row.progress === "未送審") return [];
    try {
      return [{ caseNumber: row.caseNumber, progress: row.progress, submittedDate: portalSubmittedDate(row.rocSubmittedDate) }];
    } catch {
      return [];
    }
  });
  store.refreshSubmittedProgress(category, verified);
}

export function registrationListEvidence(store: CaseStore, result: {
  cases: CaseListRow[];
  total: number;
}, purpose: "preflight" | "reapply" | "reconcile" = "reconcile"): Awaited<ReturnType<SearchRegistrations>> {
  let complete = result.total === result.cases.length &&
    new Set(result.cases.map(row => row.caseNumber)).size === result.total;
  const cases = result.cases.flatMap(row => {
    if (!row.caseNumber) {
      complete = false;
      return [];
    }
    let submittedDate: string;
    try {
      submittedDate = portalSubmittedDate(row.rocSubmittedDate);
    } catch {
      complete = false;
      return [];
    }
    const stored = store.findByNumber(row.caseNumber);
    if (!stored && purpose === "preflight") return [];
    // Local evidence may block a duplicate but cannot prove a platform submission.
    const actual = stored?.category !== "register" || stored.submittedDate !== submittedDate ? undefined
      : stored.state === "submitted" ? stored.actual
      : purpose !== "reconcile" && stored.detailSource ? stored.prefill : undefined;
    return [{ caseNumber: row.caseNumber, progress: row.progress, submittedDate, actual }];
  });
  return { complete, cases };
}

export function cachedCaseSummary(store: CaseStore, query: Query): Summary | undefined {
  if (!query.caseNumber) return;
  const cached = store.findByNumber(query.caseNumber);
  if (!cached || cached.progress !== "已核准" || cached.state !== "submitted") return;
  if (!matches(query, { ...cached, progress: cached.progress, caseNumber: query.caseNumber, intervals: cached.actual })) return;
  return { localId: cached.localId, progress: cached.progress, submittedDate: cached.submittedDate };
}

export async function queryCases(store: CaseStore, query: Query, readPages: ReadPages, forceRefresh = false) {
  const results = new Map<string, Summary>();
  const coverage: { progress?: string[]; status: ResultPage["coverage"]; dates?: Dates }[] = [];
  const response = (source: "local" | "portal", status: "ok" | "needs_input" | "pending_verification") =>
    ({ source, status, cases: [...results.values()], coverage });
  if ((!query.caseNumber?.trim() && !query.dates) || (query.dates &&
      (!validDay(query.dates.from) || !validDay(query.dates.to) || query.dates.from > query.dates.to)))
    return response("local", "needs_input");

  const cached = forceRefresh ? undefined : cachedCaseSummary(store, query);
  if (cached) {
    results.set(cached.localId, cached);
    return response("local", "ok");
  }

  let uncertain = false;
  const statuses = [...new Set(query.progress)];
  const groups = statuses.includes("未送審") && statuses.length > 1
    ? [["未送審"], statuses.filter(value => value !== "未送審")] : [query.progress];
  for (const progress of groups) {
    const filter = { ...query, progress };
    let sawPage = false;
    try {
      for await (const page of readPages(filter)) {
        sawPage = true;
        const dates = page.coveredDates ?? (page.coverage === "complete" ? query.dates : undefined);
        const partial = page.coverage === "complete" && query.dates && dates &&
          (dates.from > query.dates.from || dates.to < query.dates.to);
        const status = partial ? "partial" : page.coverage;
        coverage.push({ progress, status, dates });
        if (status !== "complete") uncertain = true;
        if (status === "rejected" || (status === "partial" && query.dates && !dates)) continue;
        for (const row of page.cases) {
          if (!matches(filter, row) || (dates && !matches({ ...filter, dates }, row))) continue;
          if (!row.caseNumber.trim() || (row.progress === "未送審" && row.rocSubmittedDate !== null)) {
            uncertain = true;
            continue;
          }
          const day = row.progress === "未送審" ? null : portalSubmittedDate(row.rocSubmittedDate);
          const previous = results.get(row.caseNumber);
          if (previous && previous.progress === row.progress && previous.submittedDate === day) continue;
          if (previous && !(previous.progress === "未送審" && day)) {
            uncertain = true;
            continue;
          }
          const localId = day ? store.syncSubmitted({ ...row, submittedDate: day, actual: row.intervals }) :
            store.syncDraft(row, row.intervals);
          results.set(row.caseNumber, { localId, progress: row.progress, submittedDate: day });
        }
      }
    } catch {
      uncertain = true;
    }
    if (!sawPage) uncertain = true;
  }
  return response("portal", uncertain || !results.size ? "pending_verification" : "ok");
}
