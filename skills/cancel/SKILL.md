---
name: cancel
description: 使用者要刪除、註銷、撤銷或撤回申請時使用。
---

# 刪除與申請撤案

已核准案件禁止變更、撤銷、註銷或刪除。未送審刪除整筆申請，審核中申請撤案。變更時間或地點均先核實原案已移除，再重新登錄，保留其餘班次。

先呼叫 `bbgu_removal_lookup`，提供案件 localId、本人提供的 caseNumber 或 dates（from 和 to 皆為 YYYY-MM-DD），可加 institutionCode。只查本機，勿把登錄啟動識別碼當成案件 localId。located 時沿用回傳的 localId 與 progress。not_found 時用本人提供的日期或案號，未知進度可省略。多筆或條件不明先請本人補充。

先說明所有支援時段都會被移除。確認本人要移除整案後，呼叫 `bbgu_cancel` 並傳入原案條件。只改部分班次請改用變更流程。

工具會在同次登入核對平台，審核中查無才單查已核准。勿另開查詢或使用通用瀏覽器。accepted 只代表啟動。保存 requestId，請本人在專用 Chrome 登入，核對「BBGU 全案時段」和平台案號，親自決定是否確認。請本人先保留視窗，回到對話告知結果。

本人回覆後用原 requestId 呼叫 `bbgu_removal_result`，勿重發操作。started 或 ready_for_review 表示仍在進行。approved_locked 要告知「該案件已核准，無法變更或刪除」。needs_confirmation、pending_verification、逾時或中斷均停下請本人核對，不能推定成功。deleted 表示已核實刪除，withdrawn 表示已查到申請撤案。共用模式下，確認完成後可保留視窗接續操作，全部完成後由本人關窗。

收到 session_busy 時請本人先完成原操作，不要排隊重試。session_recovery_required 或 needs_verification 時先核對原回執與專用視窗，勿重送。
