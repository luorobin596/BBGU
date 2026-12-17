# Institution and Shift Settings

## Look Up and Apply Saved Settings

1. 每次新對話都重新呼叫 `bbgu_settings_find_institution`，傳 `name`（全名或別名）或 `institutionCode` 擇一。沿用本人在本次對話確認的機構與代碼。
2. 需要班別時，取得唯一 `institution` 後，以其 `code` 和班別名稱或別名呼叫 `bbgu_settings_find_shift`（`institutionCode`、`name`）。同名班別依機構分別取值。
3. 遇到 `ambiguous`，請本人核對機構代碼或正式班別名稱後重查。若確認結果與本機設定衝突，先呈現差異並請本人核對。
4. 同一班別有多日時列出日期並確認缺少的起訖。當次時段與設定不符時並列請本人選擇。當日調整只影響本次申請，另有明示更新設定才重新提案。

## Propose Settings Changes

取得可信機構代碼並由本人確認設定內容後，依需求提案。首次設定機構與班別時，先完成機構保存與讀回，再提案保存班別。

| 工具 | 輸入 |
|---|---|
| `bbgu_settings_propose_institution` | 傳 `institutionCode` 及完整的 `aliases`。除非本人明示移除，保留其餘別名。首次保存另傳 `institution`（`name`、`city`、`district`、`category`，類別為「醫事機構」或「非醫事機構」） |
| `bbgu_settings_propose_shift` | 傳 `institutionCode`、正式班名 `name`、`aliases`、`startTime` 與 `endTime`（`HH:mm`） |

## Approve and Verify Each Change

- `pending_approval` 時以該筆 `requestId` 呼叫 `bbgu_settings_apply`，由本人在同一對話的 MCP 表單核准。文字同意只供核對內容。
- `applied` 後用對應的具名查詢讀回。回覆中斷時用 `bbgu_settings_get_result` 按原識別碼查證。
- 拒絕、取消、逾時或失效均回報未保存，重新提案前先取得本人意願。只有本次已核對且具備完整起訖時，才可用明確欄位繼續準備一次性申請。
