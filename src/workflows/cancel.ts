import type { Interval } from "../records/store.js";
import { sameShift } from "./check-shifts.js";
import { findOriginalRegistration, uniqueShifts, type FindOriginal, type OriginalRegistration,
  type OriginalSelection } from "./original-registration.js";

type CancellationPlan = {
  original: OriginalRegistration;
  affected: readonly Interval[];
} & (
  { action: "withdraw"; section: "case-query"; progress: "審核中" } |
  { action: "cancel"; section: "cancel"; progress: "未送審" }
);

type CancellationEvidence = {
  caseNumber: string;
  outcome: "withdrawn" | "cancelled" | "abandoned" | "unknown";
  intervals?: readonly Interval[];
};

export function verifyCancellation(plan: CancellationPlan, evidence?: CancellationEvidence) {
  if (evidence?.caseNumber !== plan.original.caseNumber) return { status: "pending_verification" } as const;
  if (evidence.outcome === "abandoned") return { status: "abandoned" } as const;
  if (plan.action === "withdraw" && evidence.outcome === "withdrawn") {
    return { status: "verified", confirmed: plan.affected } as const;
  }
  if (plan.action === "cancel" && evidence.outcome === "cancelled" && evidence.intervals?.length &&
      uniqueShifts(evidence.intervals) &&
      evidence.intervals.every(shift => plan.affected.some(expected => sameShift(shift, expected)))) {
    const confirmed = evidence.intervals;
    const remaining = plan.affected.filter(shift => !confirmed.some(value => sameShift(value, shift)));
    return { status: remaining.length ? "partial" : "verified", confirmed, remaining } as const;
  }
  return { status: "pending_verification" } as const;
}

export async function prepareCancellation(
  selection: OriginalSelection,
  intervals: readonly Interval[] | undefined,
  actions: { find: FindOriginal; handoff: (plan: CancellationPlan) => Promise<boolean> },
) {
  try {
    const found = await findOriginalRegistration(selection, actions.find);
    if (found.status !== "identified") return found;
    const { original } = found;
    let plan: CancellationPlan;
    if (original.progress === "審核中") {
      plan = { original, affected: original.intervals, action: "withdraw", section: "case-query", progress: "審核中" };
    } else {
      if (!intervals?.length || !uniqueShifts(intervals) ||
          !intervals.every(shift => original.intervals.some(value => sameShift(shift, value)))) {
        return { status: "needs_confirmation" } as const;
      }
      plan = { original, affected: intervals, action: "cancel", section: "cancel", progress: "未送審" };
    }
    if (!await actions.handoff(plan)) return { status: "needs_confirmation" } as const;
    return { status: "ready_for_review", plan } as const;
  } catch {
    return { status: "pending_verification" } as const;
  }
}
