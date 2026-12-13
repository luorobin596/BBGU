import { validateListQuery, type ListQuery, type inspectQueryPage } from "../browser/query.js";
import type { CaseStore, Interval } from "../records/store.js";
import { cachedCaseSummary, portalSubmittedDate, refreshCaseListProgress } from "./case-query.js";
import { locateCancellationTarget } from "./cancellation-target.js";
import { sameShift, shiftSearch } from "./check-shifts.js";
import { reconcileRegistration } from "./reconcile.js";

export type QueryRequest = Omit<ListQuery, "progress"> & {
  progress?: string[]; localId?: string; forCancellation?: boolean; forceRefresh?: boolean;
  startTime?: string; endTime?: string;
};
type List = Awaited<ReturnType<typeof inspectQueryPage>>;
type RegistrationRecord = NonNullable<ReturnType<CaseStore["read"]>>;
type Summary = { localId: string; progress: string; submittedDate: string | null };
const active = ["未送審", "審核中", "已核准"];
const clock = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

export function validateQueryRequest(q: QueryRequest) {
  if (!q || (q.forceRefresh !== undefined && typeof q.forceRefresh !== "boolean") ||
      (q.forCancellation !== undefined && typeof q.forCancellation !== "boolean") ||
      (q.localId !== undefined && (q.category !== "register" || typeof q.localId !== "string" || !q.localId.trim())) ||
      (q.forCancellation && (q.category !== "register" || q.institutionName || q.practitionerId || q.practitionerName || q.startTime)) ||
      ((q.startTime !== undefined || q.endTime !== undefined) &&
        (q.category !== "register" || !q.dates || q.dates.from !== q.dates.to ||
        !clock.test(q.startTime ?? "") || !clock.test(q.endTime ?? "") || q.startTime === q.endTime))) throw Error("invalid_query");
  validateListQuery({ ...q, progress: q.progress ?? active, caseNumber: q.caseNumber ?? q.localId });
}

function matchesShift(q: QueryRequest, shift: Interval) {
  return (!q.institutionCode || shift.institutionCode === q.institutionCode) &&
    (!q.dates || shift.startAt.slice(0, 10) <= q.dates.to && shift.endAt.slice(0, 10) >= q.dates.from) &&
    (!q.startTime || shift.startAt === q.dates!.from + "T" + q.startTime && shift.endAt.slice(11) === q.endTime);
}

function localMatches(store: CaseStore, q: QueryRequest) {
  if (q.category !== "register" || q.practitionerId || q.practitionerName) return [];
  const codes = q.institutionName ? store.findInstitutions(q.institutionName).map(i => i.code) : [];
  return store.matchingRegistrations(q).filter(row => (row.actual.length ? row.actual : row.prefill).some(shift => {
    if (!matchesShift(q, shift)) return false;
    if (!q.institutionName || codes.includes(shift.institutionCode)) return true;
    const names = store.previewNames(row.localId, shift);
    return names.length === 1 && names[0] === q.institutionName;
  }));
}

function summary(record: RegistrationRecord): Summary {
  return { localId: record.localId, progress: record.progress!, submittedDate: record.submittedDate };
}

export async function executeQuery(store: CaseStore, request: QueryRequest,
  search: (filter: ListQuery) => Promise<List>, details: (number: string) => Promise<Interval[]>,
  report: (step: string) => void = () => {}) {
  validateQueryRequest(request);
  const { localId, startTime, endTime, forCancellation, forceRefresh, progress, ...fields } = request;
  if (forCancellation) {
    const target = await locateCancellationTarget(store, request, search, details);
    const row = target.candidate;
    const known = row && store.findByNumber(row.caseNumber);
    const cases = target.summary ? [target.summary] : target.status === "located" && row &&
      known?.category === "register" && known.progress === row.progress ? [summary(known)] : [];
    return { status: target.status === "located" ? (cases.length ? "ok" : "needs_confirmation") : target.status, cases };
  }
  const matches = localMatches(store, request);
  const specific = !!(localId || request.caseNumber || startTime ||
    (request.dates && request.dates.from === request.dates.to && (request.institutionCode || request.institutionName) && !progress));
  const local = specific && matches.length === 1 ? matches[0] : undefined;
  if ((localId && !local) || (startTime && matches.length > 1)) return { status: "needs_confirmation", cases: [] };
  if (!forceRefresh && !request.practitionerName && !request.practitionerId) {
    if (local?.state === "submitted" && local.progress === "已核准" && (!progress || progress.includes(local.progress)))
      return { status: "ok", cases: [summary(local)] };
    if (request.caseNumber && !request.institutionName && !startTime && !localId) {
      const cached = cachedCaseSummary(store, request);
      if (cached) return { status: "ok", cases: [cached] };
    }
  }

  const query = { ...fields };
  if (local?.caseNumber) {
    query.caseNumber = local.caseNumber;
    // The original name may be a local alias that the portal cannot search.
    delete query.institutionName;
  } else if (local) {
    const codes = new Set(local.prefill.filter(shift => matchesShift(request, shift)).map(s => s.institutionCode));
    if (codes.size === 1) {
      query.institutionCode = [...codes][0];
      delete query.institutionName;
    }
  }
  if (!query.caseNumber && !query.dates && local) query.dates = shiftSearch(local.prefill)?.dates;
  const review = !progress && local?.progress === "審核中";
  const requested = progress ?? (review ? ["審核中", "已核准"] :
    local?.progress === "未送審" || local?.progress === "已核准" ? [local.progress] : active);
  const others = requested.filter(s => s !== "未送審");
  const groups = !progress && specific ? requested.map(s => [s]) :
    [...(requested.includes("未送審") ? [["未送審"]] : []), ...(others.length ? [others] : [])];
  const results = new Map<string, Summary>();
  const candidates: { row: List["cases"][number]; intervals: Interval[] }[] = [];
  let complete = true;
  let missingDetails = 0;
  const unbound = local && !local.caseNumber;
  for (const statuses of groups) {
    const result = await search({ ...query, progress: statuses });
    if (result.total !== result.cases.length || new Set(result.cases.map(row => row.caseNumber)).size !== result.total ||
        result.cases.some(row => !statuses.includes(row.progress) || !row.caseNumber ||
          (query.caseNumber && row.caseNumber !== query.caseNumber))) {
      complete = false;
      break;
    }
    for (const row of result.cases) {
      report("同步本機案件進度");
      const known = store.findByNumber(row.caseNumber);
      const submittedDate = row.rocSubmittedDate ? portalSubmittedDate(row.rocSubmittedDate) : null;
      if (!unbound && known?.category === query.category && known.submittedDate === submittedDate &&
          (!startTime || (known.actual.length ? known.actual : known.prefill).some(shift => matchesShift(request, shift)))) {
        refreshCaseListProgress(store, query.category, [row]);
        const saved = store.read(known.localId)!;
        if (saved.progress === row.progress) { results.set(saved.localId, summary(saved)); continue; }
      }
      const intervals = await details(row.caseNumber);
      if (!intervals.length) { complete = false; missingDetails++; continue; }
      if (!intervals.some(shift => matchesShift(request, shift))) continue;
      if (unbound) {
        if (intervals.length === local.prefill.length && local.prefill.every(a => intervals.some(b => sameShift(a, b))))
          candidates.push({ row, intervals });
        continue;
      }
      report("同步本機案件進度");
      if (known?.state === "submitted" || known && known.category !== query.category) { complete = false; continue; }
      const identity = { category: query.category, caseNumber: row.caseNumber };
      const id = submittedDate && row.progress !== "未送審"
        ? store.syncSubmitted({ ...identity, submittedDate, progress: row.progress, actual: intervals })
        : !submittedDate && row.progress === "未送審" ? store.syncDraft(identity, intervals) : undefined;
      if (!id) { complete = false; continue; }
      results.set(id, { localId: id, progress: row.progress, submittedDate });
    }
    if ((review || query.caseNumber && !progress) && result.total) break;
  }
  if (unbound && complete && candidates.length === 1) {
    report("同步本機案件進度");
    const [{ row, intervals }] = candidates;
    if (row.progress === "未送審" && !row.rocSubmittedDate && !store.findByNumber(row.caseNumber) &&
        (!local.progress || local.progress === "未送審") && local.events.some(event => event.result === "ready_for_review")) {
      store.bindPreviewDraft(local.localId, row.caseNumber);
    } else if (row.progress !== "未送審" && row.rocSubmittedDate) {
      const submittedDate = portalSubmittedDate(row.rocSubmittedDate);
      await reconcileRegistration(store, local.localId, async () => ({ complete: true, cases: [
        { caseNumber: row.caseNumber, progress: row.progress, submittedDate, actual: intervals },
      ] }));
    }
    const saved = store.read(local.localId)!;
    if (saved.caseNumber === row.caseNumber && saved.progress === row.progress)
      results.set(saved.localId, summary(saved));
  }
  return { status: candidates.length > 1 ? "needs_confirmation" : complete && results.size ? "ok" : "pending_verification",
    cases: [...results.values()], ...(missingDetails ? { missingDetails } : {}) };
}
