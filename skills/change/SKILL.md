---
name: change
description: 使用者要變更支援日期、時間或機構時使用。
---

# 變更與重新登錄

使用者提供原機構或新機構名稱、簡稱或地址時，先依下列規則逐一查找並請本人確認，再查找原案或準備變更。

優先使用公開網路搜尋，核對主管機關名錄中的完整名稱、縣市、行政區及支援平台機構代碼。僅搜尋公開機構名稱與地區線索。
即使只找到一筆，也必須先在對話中顯示以下欄位並詢問本人。以實際查到的資料填寫，附來源連結。

> 完整機構名稱：…
> 縣市：…
> 行政區：…
> 機構代碼：…
> 資料來源：…
> 請確認上述完整名稱、縣市、行政區及機構代碼是否正確？

送出這則詢問後結束本回合，等待本人明確回覆。確認前不得呼叫案件查詢、設定提案、登錄、變更或撤案工具。原始名稱、搜尋結果或本機唯一匹配均不代表本人已確認。
同名時逐筆列出候選請本人選擇。缺欄位或代碼無法核實時標示待確認並詢問缺項，勿猜測。本人修正後重新列出四欄確認。本人已在本次對話確認相同資料時可沿用。詳見[共用指引](../institution-resolution.md)。

已核准案件禁止變更、撤銷、註銷或刪除。未送審刪除整筆申請，審核中申請撤案。變更時間或地點均先核實原案已移除，再重新登錄，保留其餘班次。

先呼叫 `bbgu_removal_lookup`，提供案件 localId、本人提供的 caseNumber 或 dates（from 和 to 皆為 YYYY-MM-DD），可加 institutionCode。只查本機，勿把登錄啟動識別碼當成案件 localId。located 時沿用回傳的 localId 與 progress。not_found 時用本人提供的日期或案號，未知進度可省略。多筆或條件不明先請本人補充。

說明原案全部時段都會被移除，重登需要本人另行確認送件。核對本人指定的新舊班次後，呼叫 `bbgu_change`。除原案條件外，changes 每項含 original（institutionCode、startAt 和 endAt，台灣時間 YYYY-MM-DDTHH:mm）及 replacement（code、name、times 內一組 startDate、endDate、startTime、endTime，日期 YYYY-MM-DD，時間 HHmm）。其他機構可用 institutions 陣列補 code 和 name。保留未指定修改的班次。勿另行呼叫刪除或登錄。

工具會在同次登入核對平台，審核中查無才單查已核准。勿另開查詢或使用通用瀏覽器。accepted 只代表啟動。保存 requestId，請本人在專用 Chrome 登入，核對「BBGU 全案時段」和平台案號，親自決定是否確認。請本人先保留視窗，回到對話告知結果。

本人回覆後用原 requestId 呼叫 `bbgu_removal_result`，勿重發操作。started 或 ready_for_review 表示仍在進行。approved_locked 要告知「該案件已核准，無法變更或刪除」。needs_confirmation、pending_verification、逾時或中斷均停下請本人核對，不能推定成功。deleted 表示已核實刪除，withdrawn 表示已查到申請撤案。共用模式下，確認完成後可保留視窗接續操作，全部完成後由本人關窗。

deleted 或 withdrawn 只是第一段結果，先保留視窗等候重登。removed_registration_pending 表示原案已移除，重登待核對，切勿重做移除。registration_preview 時提醒本人核對預覽並自行送件或保留草稿，詢問「送出申請後請回來告訴我。你有成功送出申請了嗎？」本人明確回覆後用結果的 launchId、group 1 呼叫 `bbgu_register_report`，已送出填 progress 審核中，暫不送出填未送審，只有 recorded 才回報已記錄。

收到 session_busy 時請本人先完成原操作，不要排隊重試。session_recovery_required 或 needs_verification 時先核對原回執與專用視窗，勿重送。
