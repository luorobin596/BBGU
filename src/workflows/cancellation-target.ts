import type { CaseStore, Interval } from "../records/store.js";
import type { ListQuery, inspectQueryPage } from "../browser/query.js";
import { reconcileRegistration } from "./reconcile.js";
import { portalSubmittedDate, refreshCaseListProgress } from "./case-query.js";
import type { OriginalSelection } from "./original-registration.js";

type List = Awaited<ReturnType<typeof inspectQueryPage>>;

// A verified approval locks the case even when its intervals are user-confirmed prefill.
export function saveApproval(store: CaseStore, row: List["cases"][number]) {
  const prior = store.findByNumber(row.caseNumber);
  if (row.progress !== "已核准" || prior?.category !== "register" || !prior.submittedDate) return;
  let date;
  try { date = portalSubmittedDate(row.rocSubmittedDate); } catch { return; }
  if (prior.submittedDate === date) store.refreshRegistrationStatus(prior, row.progress, date);
}

export async function locateCancellationTarget(store: CaseStore, selection: OriginalSelection,
  search: (query: ListQuery) => Promise<List>,
  readDetails?: (caseNumber: string) => Promise<Interval[]>) {
  const matches = store.matchingRegistrations(selection);
  if (matches.length > 1) return { status: "needs_confirmation" } as const;
  const [local] = matches;
  if ((selection.localId || selection.locationId) && !local) return { status: "needs_confirmation" } as const;
  if (local?.progress === "已核准") return { status: "approved_locked", summary: { localId: local.localId, progress: local.progress, submittedDate: local.submittedDate } } as const;
  if (local && (!local.progress || !["未送審", "審核中"].includes(local.progress))) return { status: "needs_confirmation" } as const;
  const caseNumber = local?.caseNumber ?? selection.caseNumber;
  const shifts = local?.actual.length ? local.actual : local?.prefill;
  const dates = selection.dates ?? (shifts?.length ? {
    from: shifts.map(s => s.startAt.slice(0, 10)).sort()[0],
    to: shifts.map(s => s.endAt.slice(0, 10)).sort().at(-1)!,
  } : undefined);
  if (!caseNumber && !dates) return { status: "needs_input" } as const;
  const statuses = local?.progress === "審核中" ? ["審核中", "已核准"] :
    local?.progress === "未送審" ? ["未送審"] : ["未送審", "審核中", "已核准"];
  const candidates: List["cases"] = [];
  for (const progress of statuses) {
    const result = await search({ category: "register", progress: [progress],
      ...(caseNumber ? { caseNumber } : { dates, institutionCode: selection.institutionCode }) });
    if (result.total !== result.cases.length || result.cases.some(row => row.progress !== progress ||
        (caseNumber && row.caseNumber !== caseNumber))) return { status: "pending_verification" } as const;
    candidates.push(...result.cases);
    if (candidates.length > 1) return { status: "needs_confirmation" } as const;
    if (candidates.length && (caseNumber || local?.progress)) break;
  }
  const [row] = candidates;
  if (!row) return { status: "pending_verification" } as const;
  if (!caseNumber) {
    if (!readDetails || local?.progress !== "審核中" || !row.rocSubmittedDate)
      return { status: "needs_confirmation", candidate: row } as const;
    const actual = await readDetails(row.caseNumber);
    const submittedDate = portalSubmittedDate(row.rocSubmittedDate);
    const state = await reconcileRegistration(store, local.localId, async () => ({
      complete: true, cases: [{ caseNumber: row.caseNumber, progress: row.progress, submittedDate, actual }],
    }));
    if (state !== "submitted" || store.read(local.localId)?.caseNumber !== row.caseNumber)
      return { status: "needs_confirmation", candidate: row } as const;
  }
  if (row.progress === "已核准") {
    saveApproval(store, row);
    const saved = store.findByNumber(row.caseNumber);
    if (saved?.category !== "register" || saved.progress !== row.progress ||
        saved.submittedDate !== portalSubmittedDate(row.rocSubmittedDate))
      return { status: "approved_locked", candidate: row } as const;
    return { status: "approved_locked", candidate: row, summary: {
      localId: local?.localId ?? saved.localId, progress: saved.progress, submittedDate: saved.submittedDate,
    } } as const;
  }
  refreshCaseListProgress(store, "register", candidates);
  return { status: "located", candidate: row } as const;
}

export async function verifyRemovalResult(store: CaseStore, caseNumber: string, progress: "未送審" | "審核中",
  search: (query: ListQuery) => Promise<List>) {
  const statuses = progress === "審核中" ? ["審核中", "已核准", "申請撤案"] : ["未送審", "審核中", "已核准"];
  for (const status of statuses) {
    const { total, cases } = await search({ category: "register", caseNumber, progress: [status] });
    if (total !== cases.length || total > 1) return "pending_verification";
    if (!total) continue;
    if (cases[0].caseNumber !== caseNumber || cases[0].progress !== status) return "pending_verification";
    if (status === "已核准") {
      saveApproval(store, cases[0]);
      return "approved_locked";
    }
    return status === "申請撤案" ? "withdrawn" : "pending_verification";
  }
  return progress === "未送審" ? "deleted" : "pending_verification";
}
