---
name: register
description: >-
  使用者希望依文字、圖片或已授權日曆準備報備支援申請，
  或設定支援機構別名與常用班別時使用。
---

# Register a Support Assignment

## 1. Objective

準備可由本人核對的申請預覽，依本人回報逐組記錄進度。只要求設定時，完成核准與讀回後結束。

## 2. Inputs

- 登錄需要本次日期、機構、班別或起訖時間，以及可判斷分組的事件資訊。
- 設定需要目標機構與別名，設定班別另需正式班名、別名及起訖時間。

## 3. Constraints

- 正式站交接須經宿主載入的具名 BBGU MCP 工具及本人核准表單。禁止用終端機自行建立 MCP 客戶端，或改用其他瀏覽器工具操作正式站。
- 設定逐筆取得 MCP 表單核准。文字確認只供核對內容。
- 登入、核對與送件由本人完成。勿輪詢網頁，不能從回執、關窗或未回覆推定案件進度。

## 4. Workflow

### 4.1 Identify the Schedule

只要求設定時直接進入 4.2。從本次文字、圖片或本人已授權的日曆擷取支援日期、機構、班別、原始起訖與分組線索。依臺灣時間核對日期。日曆只查本次要求的日期範圍，排除私人事件，原始圖片及日曆內容不傳至 BBGU。常用及非熱門機構均列候選，以這次的班表決定支援日期。日期模糊、用途不明或缺班表時，集中詢問缺項。

### 4.2 Find and Confirm Institutions

收到機構名稱、簡稱或地址，先依第 6 節查找。取得本人明確確認前停止並等待回覆，不呼叫後續業務工具。
公開來源缺代碼時，先請本人確認全名與地區，經本人核准啟動後由本機在正式站核對。取得可信代碼後才可提案保存設定。

### 4.3 Look Up and Configure Shifts

1. 需要帶入或保存設定時，依第 6 節的設定指引重新查詢機構，再按機構代碼查班別。
2. 同班多日列出日期並補齊起訖。當次時段與設定不符時並列請本人選擇，只有明示更新才修改常用設定。
3. 保存後讀回核對。若只要求設定，到此結束，不啟動登錄。

### 4.4 Group Assignments and Verify Times

同日接續的支援事件屬同一次申請時放在同一組，跨機構仍分列各自時段。接續判讀依本次事件及本人指示，即使沒有「巡迴」字樣也適用。獨立事件各用一組。同機構多日逐筆列出，空檔不填；重疊或來源有差異時由本人決定。

### 4.5 Prepare the Application and Launch the Browser

正式站用 `bbgu_register_launch` 傳 `groups` 陣列，每組包含一或多個機構物件（`name`、已核對的 `code`、已知的 `city`、`district`、`kind`、`times`）。逐筆展開已核對班別為 `startDate`、`endDate`（`YYYY-MM-DD`）及 `startTime`、`endTime`（`HHmm`），跨午夜以實際結束日為準。缺公開代碼時可保留核對過的全名、地區及類別供本機查碼。工具會分別請本人核准啟動網頁自動化及保存本次申請。本版使用「持續」及空白附件。

使用者明確要求離線驗收時，沿用測試入口 `bbgu_register_prepare`。已讀回且與當日一致的班別可用 `date` 和 `shift`。收到 `ready_for_review` 時由本人在同一視窗核對。 `pending_verification` 需先核對既有案件。

### 4.6 Hand Off to the User and Record the Outcome

1. 收到 accepted 後依第 8 節交接，等待本人逐組回覆。從回執恢復時也要詢問，已回答的案件免重問。
2. 本人明確回報後呼叫 `bbgu_register_report`，傳原回執 localId 作為 launchId、從 1 起算的 group 與 progress。已送出填「審核中」，明確暫不送出填「未送審」。結果不明先核對。
3. 本人核准寫入且收到 recorded 後才說已記錄。

## 5. Decision Rules

| 條件 | 行動 |
|---|---|
| 設定拒絕、取消、逾時或失效 | 回報未保存。只有本人已核對完整起訖才可用明確欄位準備一次性申請 |
| 缺少 bbgu_register_launch 或啟動失敗 | 停止並回報缺少的工具或狀態碼 |
| host_unverified | 說明目前正式入口尚未啟用 |
| 啟動回覆中斷 | 使用核准表單顯示的原本機識別碼呼叫 `bbgu_register_launch_receipt` |
| session_busy | 請本人先完成原操作，不排隊重試 |
| session_recovery_required、needs_verification | 先核對原回執與專用視窗，勿重送 |

## 6. Resources

- 收到機構名稱、簡稱、地址或 institution_conflict 時，必須讀取並遵循[支援機構查找與確認](../references/institution-resolution.md)。
- 查詢別名、帶入班別、保存設定或恢復設定結果時，讀取[機構與班別設定](references/institution-settings.md)。

## 7. Verification

- [ ] 涉及機構查找時已取得本人確認，未向外傳送原始班表或私人資料。
- [ ] 只要求設定時未啟動登錄，已保存的設定均經核准及讀回。
- [ ] 每組機構、日期及起訖與本人核對結果一致，未補入空檔。
- [ ] 已區分啟動、本人送件與記錄結果，未核實的組別仍待確認。

## 8. Output and Handoff

設定回覆列出已讀回的內容、未保存項目與缺項。
收到 accepted 時，告知指示已交付本機並保存，請本人到專用 Chrome 登入及核對預覽。
依工具回覆提醒本人，共用模式完成本筆後可關閉預覽分頁並保留其他分頁，全部完成後再關窗。單連線模式本次完成後關閉專用視窗。
在同一則交接回覆詢問「送出申請後請回來告訴我。你有成功送出申請了嗎？」依第 4.6 節逐組處理。
