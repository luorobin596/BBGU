import type { CaseStore, Interval, VerifiedCase } from "../records/store.js";
import { sameShift, shiftSearch, submittedRegistrationProgress, type RegistrationCase, type SearchRegistrations } from "./check-shifts.js";

const taipeiDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Taipei", dateStyle: "short" });

function sameShifts(actual: Interval[], prefill: Interval[]) {
  return actual.length === prefill.length && prefill.every(shift => actual.some(value => sameShift(value, shift)));
}

export function recordLocalRegistration(store: CaseStore, localId: string, data: Omit<VerifiedCase, "category">) {
  const draft = store.read(localId);
  if (!draft || draft.category !== "register") throw Error("unknown_registration");
  if (!submittedRegistrationProgress.includes(data.progress)) throw Error("invalid_submitted_progress");
  const date = new Date(data.submittedDate + "T00:00:00Z");
  if (!/^\d{4}-\d\d-\d\d$/.test(data.submittedDate) || !Number.isFinite(+date) ||
      date.toISOString().slice(0, 10) !== data.submittedDate ||
      data.submittedDate < taipeiDay.format(new Date(draft.createdAt))) throw Error("invalid_submitted_date");
  store.confirmRegistration({ ...data, category: "register" }, localId, "user");
}

export async function reconcileRegistration(store: CaseStore, localId: string, search: SearchRegistrations, options: {
  receipt?: VerifiedCase;
  caseNumber?: string;
  markPending?: boolean;
} = {}) {
  const draft = store.read(localId);
  if (!draft || draft.category !== "register") throw Error("unknown_registration");
  if (draft.state === "submitted") return "submitted" as const;
  const caseNumber = draft.caseNumber ?? options.caseNumber;
  const progress = submittedRegistrationProgress;
  const submittedAfter = taipeiDay.format(new Date(draft.createdAt));
  const submitted = (record: RegistrationCase) =>
    record.caseNumber.trim() && progress.includes(record.progress) && record.submittedDate >= submittedAfter;
  try {
    let verified: RegistrationCase | undefined;
    if (options.receipt?.category === "register" && submitted(options.receipt)) {
      verified = options.receipt;
    } else {
      const query = caseNumber ? { caseNumber, progress } : shiftSearch(draft.prefill, progress);
      if (query) {
        const result = await search(query);
        // A summary without actual times prevents ruling out a second matching case.
        const candidates = result.cases.filter(record => submitted(record) && (caseNumber
          ? record.caseNumber === caseNumber
          : !record.actual?.length || sameShifts(record.actual, draft.prefill)));
        if (result.complete && candidates.length === 1) verified = candidates[0];
      }
    }
    if (verified?.actual?.length) {
      store.confirmRegistration({ ...verified, actual: verified.actual, category: "register" }, localId);
      return "submitted" as const;
    }
  } catch {
    // A failed lookup or conflicting local identity leaves the result unresolved.
  }
  if (store.read(localId)?.state === "submitted") return "submitted" as const;
  if (options.markPending && store.mark(localId, "pending_verification", true) === "submitted") return "submitted" as const;
  return "pending_verification" as const;
}
