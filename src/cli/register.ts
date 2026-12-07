import type { Interval } from "../records/store.js";
import type { RegistrationResult } from "../workflows/register.js";

function listShifts(label: string, intervals: Interval[]) {
  for (const shift of intervals) console.log(`${label}｜${shift.institutionCode}｜${shift.startAt} – ${shift.endAt}`);
}

export function registrationReporter() {
  const reportedPreviews = new Set<string>();
  return (result: RegistrationResult) => {
    console.log(result.localId ? `${result.status}｜${result.localId}` : result.status);
    if (result.localId && reportedPreviews.has(result.localId)) return;
    if (result.localId && result.status === "ready_for_review") reportedPreviews.add(result.localId);
    listShifts("重複略過", result.duplicates);
    listShifts("部分重疊，請核對", result.overlaps);
    listShifts("查詢證據不足，待確認", result.unverified);
  };
}
