# 離線驗證證據

驗證使用虛構地點、暫存 SQLite 與替身頁面。兩類機構分別測試。未使用正式站或真實案件資料庫。

## 第一階段

| 任務 | 證據 |
|---|---|
| 1.1、1.2 | [shared-institution](../../../tests/shared-institution.spec.ts) 重播舊版以代碼合併時的衝突，再驗兩天、四地點、兩代碼、四段，涵蓋同地多段、異碼、同名異址與衝突。登錄前核對資料與時段。 |
| 1.3 | [shared-register-entrypoints](../../../tests/shared-register-entrypoints.spec.ts) 以編譯後 CLI、MCP 核准摘要及獨立替身預覽核對一組四地點。另驗已存設定與本次地點隔離、舊式唯一輸入及同碼防重。 |
| 1.4 | [shared-register-browser](../../../tests/shared-register-browser.spec.ts) 核對地址附文、候選、重排列與時間。缺漏、重複、覆蓋、中斷及時間錯誤時停止，未重試或送審。 |
| 2.1 | [shared-migration](../../../tests/shared-migration.spec.ts) 驗證舊資料升級、失敗回滾與重跑。[shared-institution](../../../tests/shared-institution.spec.ts) 驗取號、重開、明細重排與手動送審回填。僅本次使用不新增常用設定。 |
| 2.2 | [shared-institution](../../../tests/shared-institution.spec.ts) 與既有查詢回歸核對案號全案、代碼去重、地點篩選及歷史來源。MCP 納管缺少同碼異點資料時先要求補充。 |
| 2.3、2.4 | [shared-removal](../../../tests/shared-removal.spec.ts) 核對只改一段、保留三段、資料不足零移除、未核實零重登及已核准鎖定。[removal-summary](../../../tests/removal-summary.spec.ts) 以頁面替身核對單選、全案地點及來源，停在人工確認。 |
| 3.1 | [4.2 影響判定](session-4.2-assessment.md) 記錄離線範圍及待補驗條件。實際安裝與宿主證據尚未驗證。 |

## 第二階段

| 任務 | 證據 |
|---|---|
| 4.1 | [shared-migration](../../../tests/shared-migration.spec.ts) 比較直升與分段升級，驗證中斷回滾、重跑、待核准失效、缺證據保留及舊版寫入防護。 |
| 4.2、4.3 | [shared-settings](../../../tests/shared-settings.spec.ts) 對兩類機構各驗同碼甲乙、別名及同名不同起訖，重開後分別帶入。歧義、查無、拒絕、逾時、目標不符及並行異動均不寫入。另驗設定更新不改歷史。 |
| 4.4 | [shared-settings-cli](../../../tests/shared-settings-cli.spec.ts) 使用暫存終端逐筆核准並讀回，非終端拒絕。MCP 核准及讀回見 [shared-settings](../../../tests/shared-settings.spec.ts)。共用[查找指引](../../../skills/references/institution-resolution.md)及[設定指引](../../../skills/register/references/institution-settings.md)已更新。 |
| 4.5 | [shared-removal](../../../tests/shared-removal.spec.ts) 依選定地點解析同名班別後變更一段，保留其他三段與設定。第一階段案例已重跑。再次評估見 [4.2 影響判定](session-4.2-assessment.md)。 |

## 執行結果

- `npm run build` 通過。
- 業務、SQLite、CLI、MCP、封裝及共用工作階段替身的指定測試共 166 項通過。包含 `shared-institution`、`shared-migration`、`shared-settings`、`shared-settings-cli`、`shared-removal`、`shared-impact`，以及既有登錄、查詢、變更、紀錄、設定與封裝回歸。
- 獨立無頭 Chromium 的虛構頁面與 CLI、MCP 跨程序測試共 35 項通過。使用 [shared-register-browser](../../../tests/shared-register-browser.spec.ts)、[shared-register-entrypoints](../../../tests/shared-register-entrypoints.spec.ts)、[removal-summary](../../../tests/removal-summary.spec.ts) 及既有登錄、查詢、導覽測試。頁面由替身攔截，未啟停共用瀏覽器。
- `openspec validate support-shared-institution-code --strict` 通過。

## 待 PM 驗收

3.2 需本人授權後先查重，核對 MCP 參數及核准摘要，在專用 Chrome 核對一案四列四段並停在送審前。遇歧義或部分成功時停止，勿重送。

3.3 需本人回報後唯讀比對 SQLite、查詢與預覽，按實際機構類別分列去識別化證據。另一類若僅有替身證據，保留待實站。未獲業務授權不得移除真實案件。其他 Change 的人工驗收與歸檔仍由 PM 決定。
