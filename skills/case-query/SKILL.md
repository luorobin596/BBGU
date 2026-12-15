---
name: case-query
description: 使用者要查詢報備案件進度、核對特定班次或重新向平台查證時使用。
---

# 查詢案件進度

呼叫 `bbgu_case_query`，指定 category（原登錄申請用 register），提供案件 localId、本人提供的 caseNumber 或 dates（from、to 皆為 YYYY-MM-DD）。可加 institutionCode 或 institutionName。只有機構條件時先補案號或日期。localId 是本機案件識別碼，不能使用登錄啟動識別碼。

## 查特定申請

- 本人問某天某機構某班的進度時，傳同一天的 from、to、機構及 startTime、endTime（HH:mm）。只有班別名稱時，先用 bbgu_settings_find_institution 及 bbgu_settings_find_shift 核對該機構班別，無法確認就請本人提供起訖。不要猜時間。
- 本人未指定進度時省略 progress，先由 BBGU 比對本機。收到 choices 時列出相關案件，詢問要查哪一案目前的平台狀態，或搜尋期間其他案件；取得選擇前不查平台。選定既有案後傳 localId、intent: "status"；缺案號時請本人補充識別資訊。選擇期間搜尋時傳原日期與機構條件、intent: "discover"，勿帶 localId 或 caseNumber。
- 一般已核准快取可直接回答；要求確認平台現況時使用 intent: "status"。審核中先單查審核中，完整查無才單查已核准。未送審只查未送審。舊預覽進度未知時分開查未送審、審核中、已核准。平台日期精度到日，時段由本機及明細核對。
- 本人要求強制重查時傳 forceRefresh: true。本人指定篩選進度或要求日期清單時，傳 progress 陣列，保留指定範圍。不要以本機一案代替全站清單。
- 回覆註明本機或平台來源，顯示案件編號、進度、送審日期及已核實的被支援機構與支援起訖。localId 只供工具關聯。未核實欄位明確標示，勿推測。
- 同案號視為同一案。額外候選先詢問本人是否為要管理的案件；拒絕或未確認時不納管。本人確認後取得完整機構與起訖，傳 caseNumber、intent: "adopt" 及 adoptIntervals（每筆 institutionCode、startAt、endAt，格式 YYYY-MM-DDTHH:mm）核對後才納管。缺明細或核對不符時維持待確認。
- missingDetails、pending_verification、needs_confirmation 表示仍有資料待核對。不得推斷已送出、未送出或應重新登錄。

## 接續操作

第一次需要平台時提醒本人在專用 Chrome 登入。在同一對話保留視窗可繼續查詢。本人另有明確要求時，使用對應的 bbgu_register_launch、bbgu_cancel 或 bbgu_change，逐次取得核准。沿用登入不代表核准後續操作。全部完成後請本人自行關閉整個專用 Chrome。僅在工具明示共用模式時，保留視窗可跨對話接續。下一次操作會重新驗證登入，關窗後必須重新登入。

僅核對刪除前的原案狀態時可用 forCancellation: true、category: "register" 與案件 localId、案號或日期。收到 approved_locked 時告知已核准，無法變更或刪除。本人直接要求變更或移除時使用對應業務入口，不必先另開查詢。

session_busy 時等待上一操作結束。failed 時回報 stage 和 reason，勿解讀為查無案件，勿自動重送、操作通用瀏覽器或索取未遮蔽資料。

收到 session_busy 時請本人先完成原操作，不要排隊重試。session_recovery_required 或 needs_verification 時先核對原回執與專用視窗，勿重送。

若 bbgu_case_query 描述標示「離線驗收」，只接受本人明確要求的虛構 DEMO-001，傳 category=register、caseNumber=DEMO-001、forceRefresh=true。回覆標明離線、是否沿用視窗及虛構進度。勿使用真實資料、切換模式或推斷正式進度。收到 restart_required 請本人另開對話。
