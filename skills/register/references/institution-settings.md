# Institution and Shift Settings

## Look Up and Apply Saved Settings

1. 每次新對話以 `bbgu_settings_find_institution` 傳 `name`、`institutionCode` 或 `locationId` 擇一。多筆時呈現全名、代碼、地區及可得地址，請本人選定地點。
2. 先依本次上下文或本人選擇確認唯一地點，再以 `bbgu_settings_find_shift` 傳該地點的 `locationId` 及班別正式名稱或別名 `name`。舊式 `institutionCode` 僅在唯一地點時可用。
3. 僅有共用代碼及班名時先詢問地點。地點內班別別名多筆相符時列出候選。查無班別時請本人提供起訖，保留待確認。
4. 同一班別有多日時列出日期並確認缺少的起訖。當次時間與設定不符時並列請本人選擇。當日調整只影響本次申請，明示更新設定才重新提案。

## Propose Settings Changes

取得可信代碼與本人確認的完整地點後，依需求提案。首次設定機構與班別時，先完成地點保存與讀回，再提案保存班別。

| 工具 | 輸入 |
|---|---|
| `bbgu_settings_propose_institution` | 新增傳 `operation: "add"`、`institutionCode`、完整 `institution`（全名、縣市、行政區、類別及可得地址、選項資訊）與 `aliases`。修改傳 `locationId`、`operation: "update"` 及完整別名，地點資料異動另附 `institution` |
| `bbgu_settings_propose_shift` | 傳 `locationId`、正式班名 `name`、`aliases`、`startTime` 與 `endTime`（`HH:mm`） |

除非本人明示移除，保留其餘別名。新增同碼另一地點須獨立核准。舊案保留原快照，僅本次使用不新增常用設定。

## Approve and Verify Each Change

- `pending_approval` 時以該筆 `requestId` 呼叫 `bbgu_settings_apply`，由本人在同一對話的 MCP 表單核准。核對新增或修改、目標地點、原值與新值。
- `applied` 後以 `locationId` 及對應名稱讀回。回覆中斷時用 `bbgu_settings_get_result` 按原識別碼查證。
- 拒絕、取消、逾時、目標改變或核准失效時不保存設定。重新提案前請本人核對。僅本次使用須提供完整起訖。
