import type { CaseStore, Interval, VerifiedCase } from "../records/store.js";
import { sameShift, shiftSearch, submittedRegistrationProgress, type RegistrationCase, type SearchRegistrations } from "./check-shifts.js";

const taipeiDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Taipei", dateStyle: "short" });

function sameShifts(actual: Interval[], prefill: Interval[]) {
  return actual.length === prefill.length && prefill.every(shift => actual.some(value => sameShift(value, shift)));
}

export async function reconcileRegistration(store: CaseStore, localId: string, search: SearchRegistrations, options: {
  receipt?: VerifiedCase;
  caseNumber?: string;
  markPending?: boolean;
} = {}) {
  const draft = store.read(localId);
  if (!draft || draft.category !== "register") throw Error("unknown_registration");
  if (draft.state === "submitted") return "submitted" as const;
  const progress = submittedRegistrationProgress;
  const submittedAfter = taipeiDay.format(new Date(draft.createdAt));
  const submitted = (record: RegistrationCase) =>
    record.caseNumber.trim() && progress.includes(record.progress) && record.submittedDate >= submittedAfter;
  try {
    let verified: RegistrationCase | undefined;
    if (options.receipt?.category === "register" && submitted(options.receipt)) {
      verified = options.receipt;
    } else {
      const searches = options.caseNumber ? [{ caseNumber: options.caseNumber, progress }] :
        [...new Map(draft.prefill.map(shift => {
          const query = { ...shiftSearch(shift), progress };
          return [JSON.stringify(query), query] as const;
        })).values()];
      const candidates = new Map<string, RegistrationCase>();
      let complete = searches.length > 0;
      for (const query of searches) {
        const result = await search(query);
        complete &&= result.complete;
        for (const record of result.cases) {
          if (!submitted(record) || (options.caseNumber && record.caseNumber !== options.caseNumber)) continue;
          const prior = candidates.get(record.caseNumber);
          if (prior && (prior.submittedDate !== record.submittedDate || prior.progress !== record.progress ||
              (prior.actual && record.actual && !sameShifts(prior.actual, record.actual)))) complete = false;
          // A summary without actual times prevents ruling out a second matching case.
          if (record.actual && !options.caseNumber && !sameShifts(record.actual, draft.prefill)) continue;
          if (!prior || !record.actual) candidates.set(record.caseNumber, record);
        }
      }
      if (complete && candidates.size === 1) verified = [...candidates.values()][0];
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
