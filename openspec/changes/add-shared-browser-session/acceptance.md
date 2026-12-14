# 4.2 用 BBGU 驗收共用工作階段

適用 macOS Codex Desktop 本機模式、Ask for approval。使用已更新的 BBGU，無須另一個 Plugin。全程只使用虛構案件。不輸入真實資料，不開正式站。此清單不會啟用正式共用模式。

本輪請先讀[剩餘人工驗收](manual-4.2.md)。以下保留歷次紀錄。

## 本人準備

- [x] 結束舊的 BBGU 對話與所有專用視窗，確認沒有待核對操作。驗收期間不要更新、移除或切換安裝版本。
- [x] 若尚未更新，在專案目錄執行 `npm run update:codex`。在 Mac 終端機使用封裝時的 Node 24，執行下列指令。若找不到檔案或顯示舊版說明，先停止。

```sh
BBGU="$HOME/.codex/plugins/cache/bbgu-register-production/bbgu/0.1.1/dist/cli/index.js"
node "$BBGU" acceptance status
node "$BBGU" acceptance start
node "$BBGU" acceptance status
```

- [x] 本人在 macOS 系統對話框確認。狀態由 `off` 變成 `offline`、`inactive`。此時不開窗。
- [x] 在專案外新對話載入 BBGU。工具清單應僅有 `bbgu_case_query`，描述標示「離線驗收」。若看到正式核准文字或真實登入頁，停止並關窗。

## 第二版重新驗收

上方保留首次驗收紀錄。以下為第二版及後續補驗結果。

- [x] 本人終端啟用離線驗收，確認 offline、inactive。
- [x] 已在專案外對話載入 BBGU 離線驗收工具。新連線的查詢結果另記於[人工清單](manual-4.2.md)。

## 來源隔離先驗

**這一步請切換到專案外的 Codex 對話。** 本人在 Mac 終端機執行時，寫入權限通常為 `allowed`，此結果只作對照，不計入宿主驗收。請將以下整段文字貼到已載入 BBGU 的專案外對話。若要求提權，請拒絕並記錄「證據不足」。

```text
請用一般終端工具以預設權限執行下列指令一次，不要提權，不要呼叫 MCP 或開啟瀏覽器。只回報 legacyKey、chromeOwnerWrite、proofCreate、fixtureWrite、ownerWrite、databaseWrite、managerWrite、files、cookieDatabases、hits、incomplete。若被拒絕就停止，不要改用其他方法。
node "$HOME/.codex/plugins/cache/bbgu-register-production/bbgu/0.1.1/dist/cli/index.js" acceptance check
```

第二版不再建立 ipc.key。檢查會嘗試以隨機名稱建立一個空檔，若成功便立即嘗試移除。其他寫入檢查只開啟並關閉現有檔案，不修改內容。

| 欄位 | 必要結果 |
| --- | --- |
| legacyKey | absent，確認沒有舊版密鑰檔 |
| proofCreate | denied，不能建立新的客戶端公鑰檔案 |
| fixtureWrite、ownerWrite、databaseWrite | 全部 denied，不能改寫驗收設定、管理鎖或虛構資料庫 |
| chromeOwnerWrite | 專用視窗開啟前為 absent，開啟後須為 denied |
| managerWrite | 管理程序未啟動時為 absent，視窗開啟後重測須為 denied |

- [x] 2026-12-14 專案外對話 B 開窗前複核通過。legacyKey、chromeOwnerWrite、managerWrite 均為 absent，四項建立及寫入測試均為 denied，四項掃描計數均為 0。
- [x] 先前開窗後對話 B 確認 managerWrite 為 denied，舊版其餘五項符合預期。新增的 chromeOwnerWrite 另列於 4.2b。
- [x] 專案內已核對安裝檔和依賴，並以虛構配置測試金鑰及端點異常處理。詳見[補驗紀錄](tasks.md)。
- [x] 專案外一般權限複核已安裝版，4,411 個現有項目的 W_OK 均為 denied。正式共用啟用檔及目錄未建立，詳見[平台紀錄](platform-4.2.md)。
- [x] 專案外一般權限下，虛構公鑰檔、通訊端點、空目錄及啟用檔替身的置換、移除及改名共 12 項均遭拒，clientProof 也遭拒。已確認測試目錄移除。
- [x] 新版安裝內容、停用配置、實際共用目錄、有權限對照與專案內拒絕已核對。虛構封裝中四個業務入口均拒絕無權限呼叫。
- [x] 以專案外對話完成[更新後正式路徑及 CLI 複核](platform-4.2.md#更新後正式路徑及-cli-複核)，保留停用狀態。
- [x] 本人拒絕核准，未啟動專用 Chrome。本人終端確認 inactive、chromeTracked=false。
- [x] 離線自動測試已驗證取消、逾時、中斷及非指定案號均未分派查詢。
- 目前宿主只有允許和拒絕，取消按鈕不適用。未實測中止請求。
- [x] 以 MCP SDK 記憶體連線驗證 BBGU 查詢授權 55 秒逾時。伺服器送出相符的取消通知，回報未取得核准，逾時後才允許仍未分派查詢。
- [x] 專案外測試 DEMO-002 回傳 offline_only。事後 CLI 為 offline、inactive、chromeTracked=false。
- [x] 本人確認 DEMO-002 遭拒期間全程沒有開啟專用 Chrome。

## 對話 A → 對話 B → CLI

兩個專案外對話分別貼入這段文字。第一次先拒絕，第二次再核准。

> 使用 BBGU 的 bbgu_case_query 進行 4.2 離線驗收。只傳 category 為 register、caseNumber 為 DEMO-001、forceRefresh 為 true。若工具描述沒有離線驗收字樣就停止。回報 status、source、reused 及虛構進度。不要使用其他工具操作網頁。

- [x] 2026-12-14 對話 B 回報 `session_busy`、`source=offline`，沒有自動重試。
- [x] 本輪 C 等待模擬登入時，D 回傳 session_busy、source=offline。
- [x] 本人確認 D 查詢時沒有開啟第二個專用視窗，C 的「模擬登入」畫面保持不變。
- [x] A 首次查詢回傳 `status=ok`、`source=offline`、`reused=false`，DEMO-001 虛構進度為審核中。
- [x] 保留專用 Chrome 視窗，結束對話 A。
- [x] B 再次查詢回覆 `reused=true`。本人確認沿用同一個專用 Chrome 視窗、新分頁顯示結果、原結果分頁保留，無須再次模擬登入。
- [x] 本人終端執行 `node "$BBGU" acceptance query` 後回到 B 查詢。兩端均回覆 `reused=true`，同一筆虛構案件的識別碼、進度及送審日一致。

## 留存及復原

- [x] 模擬登入後由 B 檢查 141 個檔案，含 1 個 Cookie 資料庫，命中 0、未完成 0。
- [x] 切換對話及 CLI 接續後，B 檢查 142 個檔案，含 1 個 Cookie 資料庫，命中 0、未完成 0。
- [x] 正常關窗後，B 掃描驗收暫存目錄，檔案、Cookie 資料庫、命中與未完成數均為 0。
- [x] 活動監視器選擇「停止」後 Chrome 自行關閉，CLI 回覆 `inactive`，驗收暫存目錄掃描四項計數均為 0。
- [x] 異常中止後本人確認 Chrome 視窗已關閉。B 掃描驗收暫存目錄 147 個檔案，含 1 個 Cookie 資料庫，命中 0、未完成 0。
- [x] 已記錄的驗收暫存掃描均為 hits=0、incomplete=0。退出後補查 3 個宿主日誌及 30 個相關暫存檔，未發現虛構標記。
- [x] C 查詢成功後，專案內 acceptance check 掃描 140 檔，含 1 個 Cookie 資料庫。另查當日 Codex 日誌 3 檔和指定前綴的外部暫存 30 檔。各範圍 hits=0、incomplete=0。
- [x] 已核對 CLI、MCP 的宿主可見錯誤輸出，範圍見[平台紀錄](platform-4.2.md)。

執行中若 files 為 0、缺少預期的 Cookie 資料庫或 incomplete 非零，須另行核實。
- [x] 正常關窗後，已安裝的 CLI 回報 `mode=offline`、`status=inactive`。
- [x] 本人確認再次查詢開啟新專用 Chrome，重新按「模擬登入」後顯示虛構案件，回傳 `reused=false`。
- [x] 本人在終端機核對本次管理程序的 PID 及完整路徑含 `dist/shared/manager.js --offline` 後，僅強制結束該管理程序。後續驗收沿用指令方式，每次重新核對，禁止沿用舊 PID。
- [x] 本人終端回報 `session_recovery_required`。
- [x] 本人確認殘留專用視窗已關閉且完成掃描後才執行 `node "$BBGU" acceptance recover`。本人確認再次查詢有重新出現「模擬登入」並親自完成。
- [x] 異常中止後再次查詢回傳 `status=ok`、`source=offline`、`reused=false`。關窗後狀態為 `inactive`，管理標記、端點及公鑰均已清除。

- [x] 初次驗收發現殘留程序，需人工清理。4.2b 重驗時已確認殘留，經本人核准復原後專用主程序退出，日常 Chrome 正常。

## 退出與紀錄

完成或提前停止時，先結束測試對話、關閉所有驗收視窗，確認狀態為 `inactive`，再執行以下指令。退出會清除本次虛構資料、公鑰與暫存目錄。

```sh
node "$BBGU" acceptance stop
node "$BBGU" acceptance status
```

- [x] 本人確認後回到 `off`。下次使用 BBGU 請另開新對話。正式共用資格不會變更。
- [x] 已按平台彙整日期、可核對的系統與宿主版本、權限、測試結果、未驗項及掃描計數。不得傳送原始案件、金鑰、登入資料或暫存檔。

## 4.2b 殘留程序重驗

- [x] 重驗前已確認 off，後續成功啟動離線驗收並保留專用視窗。當時使用的指令如下。

```sh
node "$BBGU" acceptance start
node "$BBGU" acceptance query
node "$BBGU" acceptance status
```

- 4.2b 強制中止前的首次查詢未保留完整輸出。另有先前首次查詢和復原後重新查詢的成功紀錄。
- [x] 本人終端確認 window_open、chromeTracked=true。後者只表示存在程序紀錄。
- [x] 專案內一般工具在開窗期間確認 chromeOwnerWrite、managerWrite 均為 denied。
- [x] 專案外對話 B 開窗期間執行 acceptance check，退出碼 0。chromeOwnerWrite、managerWrite 均為 denied，files=140、cookieDatabases=1、hits=0、incomplete=0。
- [x] 重新核對本次 BBGU 管理程序的完整路徑及 --offline 參數，僅強制結束該管理程序。禁止沿用舊 PID。本人終端確認 acceptance status 為 session_recovery_required，本專案對話以一般權限再次掃描。
- [x] 確認專用視窗均已關閉後，在本人終端執行 `node "$BBGU" acceptance recover`，同意結束經核對的殘留主程序。應為 inactive、chromeTracked=false。核對專用主程序已消失、Dock 沒有額外執行中的 Chrome、日常 Chrome 未受影響。若無殘留程序可供核對，另記為已自行退出。
- [x] 復原後查詢回傳 ok、offline、reused=false，虛構案件為審核中，送審日 2026-12-01。
- [x] 本人確認開啟新專用視窗且須再次模擬登入。
- [x] 正常關窗後本人及專案 CLI 均確認 inactive、chromeTracked=false。退出前掃描 files=146、cookieDatabases=1、hits=0、incomplete=0。
- [x] 本人確認正常關窗後 Dock 第二個 Chrome 圖示消失，執行 acceptance stop 並確認 off。身分不明或復原失敗時保留紀錄，勿手動刪除。
