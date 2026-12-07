import type { Interval } from "../records/store.js";
import { sameShift } from "./check-shifts.js";
import { findOriginalRegistration, uniqueShifts, validInterval, type FindOriginal, type OriginalRegistration,
  type OriginalSelection } from "./original-registration.js";

type Modification = { original: Interval; replacement: Interval };

export async function prepareChange(selection: OriginalSelection, changes: readonly Modification[], actions: {
  find: FindOriginal;
  handoff: (plan: { original: OriginalRegistration; progress: "未送審"; changes: readonly Modification[] }) => Promise<boolean>;
  cancellation: (plan: { original: OriginalRegistration; action: "withdraw" | "cancel"; affected: readonly Interval[] }) =>
    Promise<{ originalCaseNumber: string; confirmed: readonly Interval[] } | undefined>;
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
    const withdrawn = original.progress === "審核中";
    const moving = changes.filter(change => change.original.institutionCode !== change.replacement.institutionCode);
    if (!withdrawn && moving.length && moving.length !== changes.length) {
      return { status: "needs_confirmation" } as const;
    }
    if (!withdrawn && !moving.length) {
      if (!await actions.handoff({ original, progress: "未送審", changes })) return { status: "needs_confirmation" } as const;
      return { status: "ready_for_review", action: "change" } as const;
    }

    const affected = withdrawn ? original.intervals : changes.map(change => change.original);
    const replacements = affected.map(shift => changes.find(change => sameShift(change.original, shift))?.replacement ?? shift);
    if (!uniqueShifts(replacements)) return { status: "needs_confirmation" } as const;

    const evidence = await actions.cancellation({
      original, action: withdrawn ? "withdraw" : "cancel", affected,
    });
    if (evidence?.originalCaseNumber !== original.caseNumber ||
        evidence.confirmed.length !== affected.length ||
        !affected.every(shift => evidence.confirmed.some(value => sameShift(shift, value)))) {
      return { status: "pending_verification" } as const;
    }
    if (!await actions.prepareRegistration(replacements)) return { status: "pending_verification" } as const;
    return { status: "ready_for_review", action: "register" } as const;
  } catch {
    return { status: "pending_verification" } as const;
  }
}
