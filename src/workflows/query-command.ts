import { progressScope } from "./manual-deletion.js";
import { caseSummary, type RegistrationRecord, type Summary } from "./case-summary.js";
import { validateListQuery, type ListQuery, type inspectQueryPage } from "../browser/query.js";
import { sameIntervals, type CaseStore, type Interval } from "../records/store.js";
import { cachedCaseSummary, portalSubmittedDate, refreshCaseListProgress } from "./case-query.js";
import { locateCancellationTarget } from "./cancellation-target.js";
import { sameShift, shiftSearch } from "./check-shifts.js";
import { reconcileRegistration } from "./reconcile.js";
import { checkKnownInstitution } from "./institution-resolution.js";

export type QueryRequest = Omit<ListQuery, "progress"> & {
  progress?: string[]; localId?: string; locationId?: string; forCancellation?: boolean; forceRefresh?: boolean; localOnly?: boolean;
  startTime?: string; endTime?: string;
  intent?: "status" | "discover" | "adopt"; adoptIntervals?: Interval[];
};
type List = Awaited<ReturnType<typeof inspectQueryPage>>;
const active = ["未送審", "審核中", "已核准"];
const clock = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

export function validateQueryRequest(q: QueryRequest) {
  if (!q || (q.localOnly !== undefined && typeof q.localOnly !== "boolean") ||
      (q.localOnly && (q.intent || q.forceRefresh || q.forCancellation)) ||
      (q.forceRefresh !== undefined && typeof q.forceRefresh !== "boolean") ||
      (q.forCancellation !== undefined && typeof q.forCancellation !== "boolean") ||
      (q.intent !== undefined && !["status", "discover", "adopt"].includes(q.intent)) ||
      (q.intent === "discover" && (!!q.localId || !!q.caseNumber)) ||
      (q.intent === "adopt" && (!!q.localId || !!q.startTime)) ||
      (q.intent === "adopt" ? (!q.caseNumber || !Array.isArray(q.adoptIntervals) || !q.adoptIntervals.length ||
        !q.adoptIntervals.every(validInterval)) : q.adoptIntervals !== undefined) ||
      (q.forCancellation && q.intent !== undefined) ||
      (q.localId !== undefined && (typeof q.localId !== "string" || !q.localId.trim())) ||
      (q.locationId !== undefined && (typeof q.locationId !== "string" || !q.locationId.trim())) ||
      (q.forCancellation && (q.category !== "register" || q.institutionName || q.practitionerId || q.practitionerName || q.startTime)) ||
      ((q.startTime !== undefined || q.endTime !== undefined) &&
        (q.category !== "register" || !q.dates || q.dates.from !== q.dates.to ||
        !clock.test(q.startTime ?? "") || !clock.test(q.endTime ?? "") || q.startTime === q.endTime))) throw Error("invalid_query");
  validateListQuery({ ...q, progress: q.progress ?? active, caseNumber: q.caseNumber ?? q.localId });
}

function validInterval(i: Interval) {
  const validTime = (s: string) => typeof s === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(s) &&
    Number.isFinite(+new Date(s + ":00Z")) && new Date(s + ":00Z").toISOString().slice(0, 16) === s;
  return !!i && typeof i.institutionCode === "string" && /^[A-Za-z0-9-]{1,32}$/.test(i.institutionCode) &&
    validTime(i.startAt) && validTime(i.endAt) && i.startAt < i.endAt;
}

function matchesShift(q: QueryRequest, shift: Interval) {
  return (!q.institutionCode || shift.institutionCode === q.institutionCode) &&
    (!q.locationId || shift.location?.locationId === q.locationId) &&
    (!q.dates || shift.startAt.slice(0, 10) <= q.dates.to && shift.endAt.slice(0, 10) >= q.dates.from) &&
    (!q.startTime || shift.startAt === q.dates!.from + "T" + q.startTime && shift.endAt.slice(11) === q.endTime);
}

function matchesLocation(store: CaseStore, q: QueryRequest, row: RegistrationRecord, shift: Interval) {
  if (!matchesShift(q, shift)) return false;
  if (!q.institutionName || shift.location?.name === q.institutionName) return true;
  const ids = store.findSavedLocations({ name: q.institutionName }).map(i => i.locationId);
  if (shift.location && ids.length === 1 && ids[0] === shift.location.locationId) return true;
  const names = store.previewNames(row.localId, shift);
  return !shift.location && names.length === 1 && names[0] === q.institutionName;
}

function localMatches(store: CaseStore, q: QueryRequest) {
  if (q.practitionerId || q.practitionerName) return [];
  return store.matchingCases(q.category, q, true).filter(row =>
    (row.actual.length ? row.actual : row.prefill).some(shift => matchesLocation(store, q, row, shift)));
}

function historyOf(store: CaseStore, record: RegistrationRecord) {
  const event = record.events.slice().reverse().find(e => ["已刪除", "manual:已刪除", "rechecked:已刪除"].includes(String(e.result)));
  const source = event?.result === "已刪除" ? "verified_operation" : event?.result === "manual:已刪除" ? "manual" :
    event?.result === "rechecked:已刪除" ? "rechecked" : "unknown";
  return { progress: record.progress, operations: store.removalHistory(record.caseNumber!),
    ...(record.progress === "已刪除" && { deletion: { source, recordedAt: event?.occurredAt ?? null } }) };
}

export async function executeQuery(store: CaseStore, request: QueryRequest,
  search: (filter: ListQuery) => Promise<List>, details: (number: string) => Promise<Interval[]>,
  report: (step: string) => void = () => {},
  checkpoint?: (evidence: import("./query-evidence.js").Evidence) => void) {
  validateQueryRequest(request);
  const summary = (record: RegistrationRecord) => caseSummary(store, record);
  checkKnownInstitution(store, { code: request.institutionCode, name: request.institutionName, locationId: request.locationId });
  const location = request.locationId ? store.findLocations(request.institutionCode).find(l => l.locationId === request.locationId) : undefined;
  if (request.locationId && !location) return { status: "needs_confirmation", cases: [] };
  const { localId, locationId, startTime, endTime, forCancellation, forceRefresh, progress, ...fields } = request;
  if (forCancellation) {
    const target = await locateCancellationTarget(store, request, search, details);
    const row = target.candidate;
    const known = row && store.findByNumber(row.caseNumber);
    const record = target.summary ? store.read(target.summary.localId) : known;
    const cases = record && (target.summary || target.status === "located" && row &&
      record.category === "register" && record.progress === row.progress) ? [summary(record)] : [];
    return { status: target.status === "located" ? (cases.length ? "ok" : "needs_confirmation") : target.status, cases };
  }
  if (request.category === "register" && request.caseNumber && !request.intent && !forceRefresh &&
      !progress && !localId && !request.dates && !request.institutionCode && !request.institutionName &&
      !request.practitionerId && !request.practitionerName) {
    const history = store.findByNumber(request.caseNumber);
    if (history?.category === "register" && history.progress === "已刪除")
      return { status: "ok", cases: [summary(history)], localHistory: historyOf(store, history) };
  }
  const matches = localMatches(store, request);
  if (request.institutionName && !locationId) {
    const ids = new Set(store.findSavedLocations({ name: request.institutionName }).map(l => l.locationId));
    for (const row of matches) for (const shift of row.actual.length ? row.actual : row.prefill)
      if (shift.location?.name === request.institutionName) ids.add(shift.location.locationId);
    if (ids.size > 1) return { status: "needs_confirmation", cases: matches.map(summary) };
  }
  if (request.localOnly) {
    const rows = progress ? matches.filter(row => row.progress && progress.includes(row.progress)) : matches;
    const row = rows.length === 1 && (localId || request.caseNumber) ? rows[0] : undefined;
    return { status: "ok" as const, cases: rows.map(summary),
      ...(row?.caseNumber && { localHistory: historyOf(store, row) }) };
  }
  if (!localId && !request.caseNumber && matches.length && !request.intent && !progress)
    return { status: "needs_confirmation", cases: matches.map(summary), choices: ["status", "discover"] };
  if (request.intent === "status" && !request.caseNumber && !localId && matches.length !== 1)
    return { status: "needs_confirmation", cases: matches.map(summary) };
  const specific = !!(localId || request.caseNumber || startTime ||
    request.intent === "status") && request.intent !== "discover";
  const local = specific && matches.length === 1 ? matches[0] : undefined;
  if ((localId && !local) || (startTime && matches.length > 1)) return { status: "needs_confirmation", cases: [] };
  if (request.intent === "status" && local && !local.caseNumber)
    return { status: "needs_input", cases: [summary(local)] };
  if (!forceRefresh && !request.intent && !request.practitionerName && !request.practitionerId) {
    if (local?.state === "submitted" && local.progress === "已核准" && (!progress || progress.includes(local.progress)))
      return { status: "ok", cases: [summary(local)] };
    if (request.caseNumber && !request.institutionName && !startTime && !localId) {
      const cached = cachedCaseSummary(store, request);
      const record = cached && store.read(cached.localId);
      if (record) return { status: "ok", cases: [summary(record)] };
    }
  }

  const { intent, adoptIntervals, ...queryFields } = fields;
  const query = { ...queryFields };
  if (location) { query.institutionCode = location.code; delete query.institutionName; }
  if (local?.caseNumber) {
    // An exact case number is the portal's single-case selector.
    query.caseNumber = local.caseNumber;
    if (intent === "status" || localId) { delete query.dates; delete query.institutionCode; }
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
  // A filtered zero count is never proof of absence. Use the exact draft number alone.
  const draft = !progress && request.category === "register" && local?.caseNumber &&
    local.progress === "未送審" && !local.submittedDate && (intent === "status" || !intent) &&
    !query.dates && !query.institutionCode && !query.practitionerId && !query.practitionerName
    ? store.deletionCandidate(local.localId, local.caseNumber) : undefined;
  const review = !progress && local?.progress === "審核中";
  const requested = progress ?? (draft || intent === "discover" || intent === "status" || intent === "adopt" ?
    progressScope : review ? ["審核中", "已核准"] :
    local?.progress === "未送審" || local?.progress === "已核准" ? [local.progress] : active);
  const others = requested.filter(s => s !== "未送審");
  const groups = !progress && specific ? requested.map(s => [s]) :
    [...(requested.includes("未送審") ? [["未送審"]] : []), ...(others.length ? [others] : [])];
  const results = new Map<string, Summary>();
  const candidates: { row: List["cases"][number]; intervals: Interval[] }[] = [];
  const seen = new Set<string>();
  let listComplete = true;
  let complete = true;
  let missingDetails = 0;
  let conflict = false;
  const unbound = local && !local.caseNumber;
  // Bind the list-only update to the snapshot from before the portal request.
  const statusOnly = intent === "status" || (!intent && !startTime && (localId || request.caseNumber));
  const identified = local ?? (query.caseNumber ? store.findByNumber(query.caseNumber) : undefined);
  const statusTarget = statusOnly && identified?.category === "register" && identified.caseNumber === query.caseNumber
    && query.caseNumber ? identified : undefined;
  const checkedProgress: string[] = [];
  const caseOnly = !query.dates && !query.institutionCode && !query.institutionName && !query.practitionerId && !query.practitionerName;
  for (const statuses of groups) {
    const result = await search({ ...query, progress: statuses });
    if (result.total !== result.cases.length || new Set(result.cases.map(row => row.caseNumber)).size !== result.total ||
        result.cases.some(row => seen.has(row.caseNumber) || !statuses.includes(row.progress) || !row.caseNumber ||
          (query.caseNumber && row.caseNumber !== query.caseNumber))) {
      listComplete = false; complete = false;
      break;
    }
    checkedProgress.push(...statuses);
    if (query.caseNumber) checkpoint?.({ caseNumber: query.caseNumber, caseOnly, requestedProgress: requested,
      checkedProgress: [...checkedProgress], matchCount: seen.size + result.cases.length, listComplete: false, outcome: "incomplete" });
    for (const row of result.cases) {
      report("同步本機案件進度");
      seen.add(row.caseNumber);
      const known = statusTarget ?? store.findByNumber(row.caseNumber);
      const submittedDate = row.rocSubmittedDate ? portalSubmittedDate(row.rocSubmittedDate) : null;
      if ((locationId || request.institutionName) && (!known ||
          !(known.actual.length ? known.actual : known.prefill).some(s => matchesLocation(store, request, known, s)))) {
        // A legacy case may have no location evidence. Preserve the conflict for review
        // without attributing the case to the requested location or writing it back.
        if (known && (known.actual.length ? known.actual : known.prefill).some(s => !s.location)) {
          const intervals = statusTarget ? [] : await details(row.caseNumber);
          const prior = summary(known);
          if (intervals.length && !sameIntervals(prior.intervals, intervals)) {
            conflict = true;
            results.set(known.localId, { ...prior, portalIntervals: intervals });
          }
        }
        if (!known || (known.actual.length ? known.actual : known.prefill).some(s => !s.location)) {
          complete = false; missingDetails++;
        }
        continue;
      }
      if (query.category !== "register" && !known?.detailSource && !unbound && intent !== "adopt" && known?.category === query.category && known.submittedDate === submittedDate &&
          (!startTime || (known.actual.length ? known.actual : known.prefill).some(shift => matchesShift(request, shift)))) {
        refreshCaseListProgress(store, query.category, [row]);
        const saved = store.read(known.localId)!;
        if (saved.progress === row.progress) { results.set(saved.localId, summary(saved)); continue; }
      }
      const intervals = statusTarget ? [] : await details(row.caseNumber);
      if (known?.category === "register" && query.category === "register" && !unbound && intent !== "adopt") {
        const prior = summary(known);
        if ((row.progress === "未送審") !== (submittedDate === null) ||
            (known.submittedDate && known.submittedDate !== submittedDate) ||
            known.progress === "已刪除" || known.progress === "申請撤案" ||
            (known.progress === "已核准" && row.progress !== "已核准")) {
          complete = false; conflict = true;
          results.set(known.localId, prior);
          continue;
        }
        if (intervals.length && !sameIntervals(prior.intervals, intervals)) {
          complete = false; conflict = true;
          results.set(known.localId, { ...prior, portalIntervals: intervals });
          continue;
        }
        if (!intervals.length || (!known.detailSource && (known.state === "submitted" || !submittedDate))) {
          if (!prior.intervals.length || !store.refreshRegistrationStatus(known, row.progress, submittedDate)) {
            complete = false; conflict = true;
            continue;
          }
        } else if (submittedDate)
          store.syncSubmitted({ category: query.category, caseNumber: row.caseNumber, progress: row.progress, submittedDate, actual: intervals });
        else store.syncDraft({ category: query.category, caseNumber: row.caseNumber }, intervals);
        results.set(known.localId, { ...summary(store.read(known.localId)!), progressVerified: true });
        continue;
      }
      if (!intervals.length) {
        complete = false; missingDetails++;
        if (known?.category === query.category && !unbound && known.prefill.length) {
          results.set(known.localId, { ...summary(known), progress: row.progress, submittedDate });
          continue;
        }
        if (!unbound) results.set(row.caseNumber, { caseNumber: row.caseNumber, progress: row.progress,
          submittedDate, intervals: [], verification: "incomplete" });
        continue;
      }
      if (!intervals.some(shift => matchesShift(request, shift))) continue;
      if (unbound) {
        if (intervals.length === local.prefill.length && local.prefill.every(a => intervals.some(b => sameShift(a, b))))
          candidates.push({ row, intervals });
        continue;
      }
      if (intent === "adopt") {
        const key = (i: Interval) => JSON.stringify([i.institutionCode, i.startAt, i.endAt]);
        const expected = new Set(adoptIntervals?.map(key));
        if (known || (row.progress !== "未送審" && !submittedDate) || expected.size !== intervals.length ||
            new Set(intervals.map(key)).size !== intervals.length || intervals.some(i => !expected.has(key(i)))) {
          complete = false; continue;
        }
      } else if (!known) {
        results.set(row.caseNumber, { caseNumber: row.caseNumber, progress: row.progress, submittedDate,
          intervals, verification: "candidate" });
        continue;
      }
      report("同步本機案件進度");
      if (known?.state === "submitted" || known && known.category !== query.category) { complete = false; continue; }
      const identity = { category: query.category, caseNumber: row.caseNumber };
      const id = submittedDate && row.progress !== "未送審"
        ? store.syncSubmitted({ ...identity, submittedDate, progress: row.progress, actual: intervals })
        : !submittedDate && row.progress === "未送審" ? store.syncDraft(identity, intervals) : undefined;
      if (!id) { complete = false; continue; }
      const saved = store.read(id);
      if (saved) results.set(id, summary(saved));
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

  const evidence = query.caseNumber && !forCancellation ? {
    caseNumber: query.caseNumber, caseOnly, requestedProgress: requested, checkedProgress, matchCount: seen.size, listComplete,
    outcome: !listComplete ? "incomplete" as const : conflict ? "conflict" as const : seen.size ? "found" as const :
      caseOnly && progressScope.every(s => checkedProgress.includes(s)) ? "not_found" as const : "not_found_in_scope" as const,
  } : undefined;
  const history = evidence && store.findByNumber(evidence.caseNumber);
  if (draft && history && evidence?.outcome === "not_found" && listComplete && complete && !seen.size) {
    const current = store.deletionCandidate(draft.localId, draft.caseNumber);
    if (current && current.handoff?.requestId === draft.handoff?.requestId && current.revision === draft.revision && current.lastCheckedAt === draft.lastCheckedAt &&
        sameIntervals(current.intervals, draft.intervals))
      return { status: "manual_deletion_check" as const, cases: [], draft, evidence, localHistory: historyOf(store, history) };
  }
  const hasExternal = [...results.values()].some(row => row.verification === "candidate");
  return { status: candidates.length > 1 || hasExternal ? "needs_confirmation" : complete && results.size ? "ok" : "pending_verification",
    ...(evidence && { evidence }),
    ...(history && history.category === query.category && { localHistory: historyOf(store, history) }),
    ...(draft && { coverage: { checkedProgress, matchCount: seen.size, listComplete } }),
    ...(!listComplete ? { incompleteList: true } : {}), cases: [...results.values()], ...(missingDetails ? { missingDetails } : {}) };
}
