import type { Interval } from "../records/store.js";
import { sameShift } from "./check-shifts.js";
import { findOriginalRegistration, uniqueShifts, validInterval, type FindOriginal,
  type OriginalSelection } from "./original-registration.js";

import { cancellationPlan, verifyCancellation, type CancellationEvidence, type CancellationPlan } from "./cancel.js";

type Modification = { original: Interval; replacement: Interval };

export async function prepareChange(selection: OriginalSelection, changes: readonly Modification[], actions: {
  find: FindOriginal;
  cancellation: (plan: CancellationPlan) => Promise<CancellationEvidence | undefined>;
  prepareRegistration: (shifts: readonly Interval[]) => Promise<boolean>;
}) {
  if (!changes.length || !changes.every(change => validInterval(change.original) && validInterval(change.replacement)) ||
      !uniqueShifts(changes.map(change => change.original))) return { status: "needs_input" } as const;
  try {
    const found = await findOriginalRegistration(selection, actions.find);
    if (found.status !== "identified") return found;
    const { original } = found;
    if (!changes.every(change => original.intervals.some(shift => sameShift(shift, change.original)))) {
      return { status: "needs_confirmation" } as const;
    }
    const affected = original.intervals;
    const replacements = affected.map(shift => changes.find(change => sameShift(change.original, shift))?.replacement ?? shift);
    if (!uniqueShifts(replacements)) return { status: "needs_confirmation" } as const;
    const plan = cancellationPlan(original);
    if (!plan) return { status: "needs_confirmation" } as const;
    const result = verifyCancellation(plan, await actions.cancellation(plan));
    if (result.status !== "verified") return result;
    if (!await actions.prepareRegistration(replacements)) return { status: "pending_verification" } as const;
    return { status: "ready_for_review", action: "register" } as const;
  } catch {
    return { status: "pending_verification" } as const;
  }
}
