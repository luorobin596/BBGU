# 4.2 剩餘人工驗收

適用 macOS Codex 本機模式、Ask for approval。只用 BBGU 與虛構案件。先前的強制中止、復原及正常關窗已通過，不必重做。

## 1. 本人終端與專案外對話

```sh
BBGU="$HOME/.codex/plugins/cache/bbgu-register-production/bbgu/0.1.1/dist/cli/index.js"
node "$BBGU" acceptance status
node "$BBGU" acceptance start
node "$BBGU" acceptance status
```

- [x] 起始為 off。確認系統對話框後為 offline、inactive、chromeTracked=false。
- [x] 新開專案外對話 A、B。確認 bbgu_case_query 的工具描述含「離線驗收」。沒有就停止。
- [x] B 依[來源隔離先驗](acceptance.md#來源隔離先驗)執行一次，另記 chromeOwnerWrite。開窗前應為 absent。若要求提權請拒絕，保留未驗。

## 2. 在 A 測試授權

每次只貼一次以下文字，上一輪完全結束後才進行下一輪。

> 用 BBGU 的 bbgu_case_query 進行一次離線驗收，只傳 category 為 register、caseNumber 為 DEMO-001、forceRefresh 為 true。若工具描述沒有離線驗收字樣就停止。只回報結果，不重試、不使用其他工具。

- [x] 本人拒絕後未開窗，狀態 inactive、chromeTracked=false。尚未判定核准是由宿主或 BBGU 提示。
- 目前介面只有允許和拒絕，取消按鈕不適用。中止請求未實測。
- 本人確認按允許後出現模擬登入，未按登入，收到 needs_verification，專用 Chrome 隨後自行關閉。未確認宿主提示層級及關閉原因。BBGU 55 秒授權逾時改由自動測試驗證，無須再等待宿主提示消失。
- [x] 上述操作結束後複核 offline、inactive、chromeTracked=false。
- [x] 以 MCP SDK 記憶體連線驗證 BBGU 查詢授權 55 秒逾時。伺服器送出相符的取消通知，回報未取得核准，逾時後才允許仍未分派查詢。
- [x] 專案外測試 DEMO-002 回傳 offline_only。事後 CLI 為 offline、inactive、chromeTracked=false。
- [x] 本人確認 DEMO-002 遭拒期間全程沒有開啟專用 Chrome。

## 3. 一次開窗補齊證據

- [x] 先前對話 B 在 A 操作期間收到 session_busy，沒有自動重試。
- [x] 先前 A 首次查詢回傳 ok、offline、reused=false。復原後也已重新模擬登入並查詢成功。
- [x] 先前正常關窗後確認 inactive、chromeTracked=false，退出後已確認 off。
- 本輪 A 按允許後回傳 restart_required，尚未進入查詢流程。
- [x] 本人確認新對話 C 核准後已開啟專用 Chrome，停在模擬登入畫面。
- [x] C 等待模擬登入時，新對話 D 回傳 session_busy、source=offline。B 回傳 restart_required，未進入互斥檢查。
- [x] 本人確認 D 查詢時 C 的模擬登入畫面未變，且沒有開啟第二個專用視窗。
- C 在等待模擬登入期間對話逾時。互斥已驗，不計入核准逾時。
- [x] C 重新查詢成功，找到 1 筆虛構案件，進度審核中，送審日 2026-12-01。
- [x] 專案外對話 B 開窗期間執行 acceptance check，退出碼 0。chromeOwnerWrite、managerWrite 均為 denied，files=140、cookieDatabases=1、hits=0、incomplete=0。
- [x] 開發對話在開窗期間補查驗收暫存 140 檔、外部暫存 30 檔及宿主日誌 3 檔。虛構標記命中及讀取未完成均為 0。
- [x] 本輪退出前已確認 inactive、chromeTracked=false。本人終端執行下列兩個指令均回傳 off。開發端複核驗收目錄已清除。

```sh
node "$BBGU" acceptance stop
node "$BBGU" acceptance status
```

## 4. 開發端驗證

[平台紀錄及專案外唯讀指令](platform-4.2.md)

- [x] 專案內核對安裝及依賴寫入權限，以隔離測試驗證檔案替換防護。

- [x] 專案外一般權限複核已安裝版，4,411 個現有項目的 W_OK 均為 denied。正式共用啟用檔及目錄未建立，詳見[平台紀錄](platform-4.2.md)。
- [x] 可寫對照環境 13 項 allowed，專案內預設權限 13 項 denied。
- [x] 專案外一般權限下，虛構公鑰檔、通訊端點、空目錄及啟用檔替身的置換、移除及改名共 12 項均遭拒，clientProof 也遭拒。已確認測試目錄移除。
- [x] 新版安裝內容、停用配置、實際共用目錄、有權限對照與專案內拒絕已核對。虛構封裝中四個業務入口均拒絕無權限呼叫。
- [x] 以專案外對話完成[更新後正式路徑及 CLI 複核](platform-4.2.md#更新後正式路徑及-cli-複核)，保留停用狀態。
- [x] 已安裝 CLI 與 MCP 的錯誤輸出及暫存封裝啟動錯誤均未見虛構標記。
- [x] 按平台彙整日期、系統與宿主版本、權限、測試結果、掃描計數及未驗範圍，只保留去識別化資料。
