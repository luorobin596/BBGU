---
name: register
description: 使用者希望依文字、圖片或已授權日曆準備支援班表及單筆申請時使用。
---

# 登錄支援申請

## 辨識本次班表

從本次文字、圖片或本人已授權的日曆擷取支援日期、機構、班別、原始起訖與分組線索。依臺灣時間核對日期。日曆只查本次要求的日期範圍，排除私人事件，原始圖片及日曆內容不傳至 BBGU。常用及非熱門機構均列候選，以這次的班表決定支援日期。日期模糊、用途不明或缺班表時，集中詢問缺項。

## 查詢與首次設定

1. 以 `bbgu_settings_find_institution` 傳 `name`（全名或別名）或 `institutionCode` 擇一查詢。取得唯一 `institution` 後，以其 `code` 和班別名稱或別名查 `bbgu_settings_find_shift`（`institutionCode`、`name`）。相同班別名稱按機構取值。遇到 `ambiguous`，請本人核對機構代碼或正式班別名稱後重查。
2. 初次遇到未知縮寫或班別時，列出所有候選日期，一次請本人確認缺少的機構全名、縣市、鄉鎮市區及班別起訖。全名明確是診所時採醫事機構，類別不明才詢問。缺機構代碼時，用 `bbgu_register_lookup_institution` 傳 `name`、`city`、`district`、`kind`（`medical` 或 `other`）與至少兩字的辨識 `keyword`，避開「醫院」「診所」。查無唯一相符時，請本人在專用 Chrome 核對，等到有可信代碼再保存。
3. 本人確認設定內容後，以 `bbgu_settings_propose_institution` 傳 `institutionCode` 及完整保留的 `aliases`。首次保存的機構另傳 `institution`（`name`、`city`、`district`、`category`，類別為「醫事機構」或「非醫事機構」）。既有機構新增別名時，保留其餘別名，除非本人明示移除。機構保存後，用 `bbgu_settings_propose_shift` 傳 `institutionCode`、正式班名 `name`、`aliases`、`startTime` 與 `endTime`（`HH:mm`）。
4. 每次提案回傳 `pending_approval` 時，以 `bbgu_settings_apply` 傳該筆 `requestId`，由本人直接在同一對話的表單確認。文字同意可用來核對內容，每筆保存仍需本次 MCP 表單核准。`applied` 後以具名查詢讀回；回覆中斷時用 `bbgu_settings_get_result` 按原識別碼查證。拒絕、取消、逾時或失效均回報未保存，重新提案前先取得本人意願。只有本次已核對且具備完整起訖時，才可用明確欄位繼續準備一次性申請。
5. 下次對話重新查詢機構與班別以帶入設定。當次資料與既有班別起訖不符時，並列時段請本人選擇。本次時段調整只影響本次申請，另有明示更新設定才重新提案。

## 準備與交接

同日接續的支援事件屬同一次申請時放在同一組，跨機構仍分列各自時段。接續判讀依本次事件及本人指示，即使沒有「巡迴」字樣也適用。獨立事件各用一組。同機構多日逐筆列出，空檔不填；重疊或來源有差異時由本人決定。

以 `bbgu_register_prepare` 傳 `groups` 陣列，每組包含一或多個機構物件（`name`、已核對的 `code`、已知的 `city`、`district`、`kind`、`times`）。逐筆採用 `startDate`、`endDate`（`YYYY-MM-DD`）及 `startTime`、`endTime`（`HHmm`）。已讀回且與當日一致的班別也可傳 `date` 及 `shift`；跨午夜的班別以開始日為 `date`。本版使用「持續」及空白附件。

收到 `ready_for_review` 時，請本人回到同一個專用 Chrome 視窗核對、修改及自行送審。`pending_verification` 需先核對既有案件；`all_duplicate` 表示本批無須再準備。工具未載入、回傳 `host_unverified` 或查不到唯一機構時，說明具體停點，使用 BBGU 的具名工具與人工交接。
