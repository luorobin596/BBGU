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
    if (result.status === "ready_for_review") {
      if (result.localId) reportedPreviews.add(result.localId);
      console.error("完成本筆操作後請關閉預覽分頁。共用模式可保留其他分頁，全部完成後再關閉專用視窗。");
    }
    listShifts("重複略過", result.duplicates);
    listShifts("部分重疊，請核對", result.overlaps);
    listShifts("查詢證據不足，待確認", result.unverified);
  };
}
