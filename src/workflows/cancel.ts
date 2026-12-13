import type { Interval } from "../records/store.js";
import { findOriginalRegistration, type FindOriginal, type OriginalRegistration,
  type OriginalSelection } from "./original-registration.js";

export type CancellationPlan = {
  original: OriginalRegistration;
  affected: readonly Interval[];
  section: "case-query";
} & (
  { action: "withdraw"; progress: "審核中" } |
  { action: "delete"; progress: "未送審" }
);

export function cancellationPlan(original: OriginalRegistration): CancellationPlan | undefined {
  const base = { original, affected: original.intervals, section: "case-query" as const };
  if (original.progress === "審核中") return { ...base, action: "withdraw", progress: original.progress };
  if (original.progress === "未送審") return { ...base, action: "delete", progress: original.progress };
}

export type CancellationEvidence = {
  caseNumber: string;
  outcome: "withdrawn" | "deleted" | "abandoned" | "unknown";
};

export function verifyCancellation(plan: CancellationPlan, evidence?: CancellationEvidence) {
  if (evidence?.caseNumber === plan.original.caseNumber) {
    if (evidence.outcome === "abandoned") return { status: "abandoned" } as const;
    if (evidence.outcome === (plan.action === "withdraw" ? "withdrawn" : "deleted"))
      return { status: "verified", confirmed: plan.affected } as const;
  }
  return { status: "pending_verification" } as const;
}

export async function prepareCancellation(
  selection: OriginalSelection,
  actions: { find: FindOriginal; handoff: (plan: CancellationPlan) => Promise<boolean> },
) {
  try {
    const found = await findOriginalRegistration(selection, actions.find);
    if (found.status !== "identified") return found;
    const plan = cancellationPlan(found.original);
    if (!plan || !await actions.handoff(plan)) return { status: "needs_confirmation" } as const;
    return { status: "ready_for_review", plan } as const;
  } catch {
    return { status: "pending_verification" } as const;
  }
}
