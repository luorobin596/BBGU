---
name: case-query
description: >-
  使用者希望查詢報備支援案件、僅查本機、確認剛登錄的一筆或多筆是否保存、查案號及進度、了解能否取消，
  或重新向政府平台查證案件時使用。
---

# Check Case Status

## 1. Objective

依本人最新要求辨識要查的案件或期間，分清本機紀錄與平台查證結果，列出已核實及待核對的欄位。

## 2. Inputs

- 指定 category（原登錄申請用 register），提供案件 localId、本人提供的 caseNumber 或 dates（from、to 皆為 YYYY-MM-DD）。
- 可加 institutionCode 或 institutionName。只有機構條件時先補案號或日期。
- localId 是本機案件識別碼，不能使用登錄啟動識別碼。

## 3. Constraints

- 正式站只用具名 BBGU MCP 工具。登入與核准由本人完成，勿操作通用瀏覽器或索取未遮蔽資料。
- 本機比對回傳 choices 時，取得本人選擇前不查平台。勿以本機一案代替全站清單。
- 不從缺漏欄位推斷是否送件或應重新登錄。未經本人確認不得納管候選。

## 4. Workflow

1. 收到機構名稱、簡稱或地址時，先依第 6 節查找。取得本人明確確認前停止並等待回覆，不呼叫後續業務工具。
2. 查某日某機構某班時，傳同一天的 from、to、機構及 startTime、endTime（HH:mm）。只有班別名稱時以 `bbgu_settings_find_institution` 及 `bbgu_settings_find_shift` 核對，無法確認就請本人提供起訖。
3. 先檢查工具描述，離線驗收時只依第 5 節處理虛構案件。正式查詢呼叫 `bbgu_case_query`，未指定進度時省略 progress，先比對本機。
   本人指定只查本機，或詢問剛才登錄的案號、保存結果時，傳 localOnly=true 及原支援日期，逐組核對機構與時段。沿用已確認的機構代碼。列出筆數及第 8 節各欄位後結束，零筆也回報。僅詢問能否取消時依查得的進度說明資格。
4. 本機回傳選項時依第 8 節呈現。本人選擇後依下表接續，首次需要平台時提醒本人在專用 Chrome 登入。

| 本人選擇 | 行動 |
|---|---|
| 只查看本機紀錄 | 結束本次查詢 |
| 確認指定案件現況 | 傳該筆 localId、intent: "status"。缺案號且收到 needs_input 時，請本人補充識別資訊 |
| 依日期搜尋 | 傳原日期與機構條件、intent: "discover"，勿帶 localId 或 caseNumber |

指定案件現況缺案號時，停下等本人補充，不得省略 intent 繞過核對。

### Manual Deletion Check

本人表示已在平台刪除時，先用 `bbgu_case_query` 傳 register、原案號或已定位的 localId、intent=status，不限進度。收到 manual_deletion_check，列出案號及每個機構代碼與起訖，說明各進度都查無，詢問「您是否已自行在政府平台刪除這筆未送審案件？」並等候本人明確回覆。確認後依 [Cancel 的本機補記流程](../cancel/SKILL.md#manual-deletion)辦理。查無證據不足時說明缺項，保留本機原案。

### Add Confirmed Platform Cases to Local Records

1. 有案號且有 candidateId 的候選，即使缺明細也要詢問是否為要管理的案件。本人選定後依第 6 節確認機構，再取得全案起訖。選定案件、確認機構、補充時間均不能代替最終納管同意。
2. 在同一則回覆列出平台案號、進度、送審日期、每家機構全名、代碼與完整起訖。缺明細時說明「平台未提供明細，機構與時段將依你確認的資料保存」。詢問「是否將此案件納入 BBGU 管理？」結束回合等待明確同意。拒絕即停止。
3. 同意後呼叫 bbgu_case_query，傳 category=register、intent=adopt、caseNumber、原 candidateId、adoptIntervals（每筆 institutionCode、startAt、endAt，YYYY-MM-DDTHH:mm）與逐筆對應的 institutionNames。沿用原查詢，勿另查進度。候選限同一連線十分鐘內使用，新查詢會取代舊結果。缺識別碼或已過期時，先詢問是否重新查證。
4. 若回傳 matches，以序號與建立時間列出無案號紀錄，即使只有一筆也要詢問是否同案。本人明確選定才以相同資料加 bindLocalId 再送出。無法區分就停止。本人核准表單後，只有 adopted 才回報成功。already_managed 表示已有同案，not_applied 表示未保存。
5. 平台列表只提供案號、進度、送審日期時，外部案依本人確認的機構與時段納管，無須等待平台明細。detailSource=user 標示「本人核實」，platform 標示「平台核實」。有 portalIntervals 時並列平台與本機差異，請本人核對，勿覆寫。incompleteList 或缺少唯一案號時停止納管。候選及本機識別碼只用於工具。

## 5. Decision Rules

| 條件 | 行動 |
|---|---|
| 已核准快取 | 一般查詢可直接回答，要求平台現況時傳 intent: "status" |
| 一般單案查詢，審核中 | 先單查審核中，完整查無才單查已核准 |
| 一般單案查詢，未送審 | 只查未送審 |
| 舊預覽進度未知 | 分開查未送審、審核中、已核准 |
| 強制重查 | 傳 forceRefresh: true |
| 指定篩選進度或日期清單 | 傳 progress 陣列，保留指定範圍。平台日期精度到日，時段由本機及明細核對 |
| 僅核對刪除前狀態 | 傳 forCancellation: true、category: "register" 與案件 localId、案號或日期 |
| approved_locked | 告知已核准，無法變更或刪除 |
| missingDetails、pending_verification、needs_confirmation | 標示待核對，依缺項或選項處理 |
| session_busy | 讀取並依[共用忙碌提示](../references/session-busy.md)回覆，含 message 缺漏時的固定範本 |
| session_recovery_required、needs_verification | 核對原回執與專用視窗，勿重送 |
| failed | 回報 stage 和 reason，勿解讀為查無案件或自動重送 |

若 bbgu_case_query 描述標示「離線驗收」，只接受本人明確要求的虛構 DEMO-001，傳 category=register、caseNumber=DEMO-001、forceRefresh=true。回覆標明離線、是否沿用視窗及虛構進度。勿使用真實資料、切換模式或推斷正式進度。收到 restart_required 請本人另開對話。

## 6. Resources

收到機構名稱、簡稱、地址或 institution_conflict 時，先讀取並遵循[支援機構查找與確認](../references/institution-resolution.md)。

## 7. Verification

- [ ] 已核對查詢範圍、班別與必要的機構確認。
- [ ] 需要選擇時已等待本人回覆，未擅自查平台或納管候選。
- [ ] 逐案標示來源、核實程度及缺項，未顯示 localId。
- [ ] 查證中斷或失敗時已說明狀態，未推測進度。

## 8. Output and Handoff

分開標示查詢來源與機構時段來源。detailSource=local 顯示「本機登錄紀錄」，即使平台查詢成功也要保留此標示。若同時為 incomplete，照列預填機構代碼、名稱及起訖，註明「本機預填，實際送審時段待核實」。institutionNames 按 intervals 順序對應，缺名稱只列代碼。

案件編號依每筆 caseNumber 顯示，有值即列出。待確認是申請進度，incomplete 表示明細待核對。顯示案件編號、進度、送審日期及已核實的被支援機構與支援起訖。未核實欄位明確標示。

### Local Search Results

若回覆 `source: "local"`、`status: "needs_confirmation"` 且含 `choices`，依下列順序回覆本人：

1. 說明查詢日期與本機找到的案件數，以 `cases` 的筆數為準。逐筆列出進度、案件編號、送審日期、被支援機構及支援起訖。
2. `caseNumber` 或 `submittedDate` 為空時寫「尚無」。`intervals` 有資料時列出可用的 institutionNames、機構代碼、起訖及明細來源，沒有時寫「機構與支援起訖未核實」。若 `verification` 為 `incomplete`，明確指出尚待核對的欄位。進度依 `progress` 原值呈現。
3. 接著提供三個選項，請本人選擇。第一項只查看本機紀錄，第二項確認指定案件目前的平台狀態，第三項依日期範圍到政府平台搜尋案件。多筆案件依畫面回覆順序編號，選第二項時請本人指定案件編號序列。取得選擇前不查平台。

回覆範例，欄位及筆數依工具實際結果填寫：

> 2026-12-28 本機找到 1 筆申請。
>
> - 進度：未送審
> - 案件編號：尚無
> - 送審日期：尚無
> - 本機預填：依本機紀錄列出機構及起訖，實際送審時段待核實
>
> 你想進行哪個操作？
>
> 1. 只查看本機紀錄
> 2. 確認這筆案件目前的政府平台狀態
> 3. 依日期到政府平台搜尋案件

若有多筆，逐筆列出相同欄位，並以「案件 1」「案件 2」供本人選擇。以下為格式範例，內容依工具結果填寫：

> 2026-12-28 本機找到 2 筆申請。
>
> **案件 1**
>
> - 進度：未送審
> - 案件編號：尚無
> - 送審日期：尚無
> - 機構與支援起訖：目前未核實
>
> **案件 2**
>
> - 進度：審核中
> - 案件編號：依工具回傳的案號
> - 送審日期：依工具回傳的日期
> - 機構與支援起訖：依已核實明細列出，缺漏時標示未核實
>
> 你想進行哪個操作？
>
> 1. 只查看本機紀錄
> 2. 確認指定案件目前的政府平台狀態（請選案件 1 或案件 2）
> 3. 依日期到政府平台搜尋案件

保留案件序號與 `localId` 的對應供後續查詢。若本人未指定要查哪一筆，先請本人選定；日期搜尋涵蓋原指定範圍。

僅將 `localId` 用於後續工具呼叫。工具未提供預填時段或機構名稱時，勿從日期或識別碼推測。`needs_input` 才依缺少的資料請本人補充；尚待選擇時先呈現上述摘要與選項。

### Follow-Up Actions

本人直接要求變更或移除時使用對應業務入口，不必先另開查詢。
在同一對話保留視窗可繼續查詢。本人另有明確要求時，使用對應的 bbgu_register_launch、bbgu_cancel 或 bbgu_change，逐次取得核准。沿用登入不代表核准後續操作。全部完成後請本人自行關閉整個專用 Chrome。僅在工具明示共用模式時，保留視窗可跨對話接續。下一次操作會重新驗證登入，關窗後必須重新登入。
