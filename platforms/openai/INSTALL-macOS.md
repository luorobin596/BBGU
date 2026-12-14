# 安裝 BBGU（macOS Codex Desktop）

這份本機市集包含 BBGU Plugin、Register Skill、stdio MCP、本機 BBGU 命令列程式與已鎖定的執行期依賴。套件使用封裝時這台 Mac 的 Node.js 24 路徑。正式站預覽需要 Google Chrome。

## 安裝

1. 將 ZIP 解壓到你要長期保留的位置。在終端機進入解壓後的 `BBGU` 目錄。這裡有 `INSTALL.md`、`plugins/` 和隱藏目錄 `.agents/`。
2. 使用這台 Mac 上 ChatGPT 隨附的 Codex CLI 登錄本機市集並安裝 BBGU。完整路徑可在終端機直接執行。

   ```sh
   bbgu_codex_cli='/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex'
   "$bbgu_codex_cli" plugin marketplace add "$PWD"
   "$bbgu_codex_cli" plugin add bbgu@bbgu-register-production
   ```

3. 在 macOS Codex Desktop 切換到你準備用來驗收的專案外本機對話，選擇 **Ask for approval**，再從 `@` 選單選取 **BBGU**。

想確認本機程式可啟動時，在解壓後的 `BBGU` 目錄執行 `./plugins/bbgu/dist/cli/index.js --help`，畫面會顯示 `BBGU` 與 `bbgu` 指令用法。

## 開發中更新

已安裝本機市集的開發者可在 BBGU 原始碼目錄執行 `npm run update:codex`。指令會建置、更新已登錄的市集來源，並透過 Codex CLI 刷新同一個 Plugin。更新後開啟新的 Codex 對話載入 BBGU。

## 從交付 ZIP 更新

把原本市集資料夾改名留存，將新版解壓出的 `BBGU` 放回原本登錄的完整路徑。保留既有市集登錄，使用上方的 `bbgu_codex_cli` 路徑重新安裝。

```sh
"$bbgu_codex_cli" plugin remove bbgu@bbgu-register-production
"$bbgu_codex_cli" plugin add bbgu@bbgu-register-production
```

在專案外的本機對話載入 BBGU 後，先確認工具清單有 `bbgu_register_launch` 及 `bbgu_register_launch_receipt`，再進行正式站驗收。

## 正式站人工驗收

1. 用自然語言提供一筆你確實需要辦理的支援班表。核對機構、日期與時段，再依序核准啟動網頁自動化和保存本次申請。如果工具回傳 `host_unverified`，請先確認 BBGU 已透過本機市集安裝，且對話使用第 3 步的宿主設定。
2. 確認 Codex 收到 `accepted` 與本機識別碼。此回執可查回已保存的申請指示。
3. 切換到 BBGU 專用 Chrome，親自登入。在同一 Chrome 視窗核對預覽的機構、日期、時段，並確認表單仍可編輯。
4. 本次驗收到人工預覽即可。單連線模式請於核對後關窗。共用模式可關閉預覽分頁並保留其他分頁，全部完成後再關窗。

## 確認共用模式

更新或回退前，先完成或停止舊操作並關閉所有 BBGU 專用視窗。新版無法接管舊版 Chrome。請用與外掛同一份受信任安裝的 CLI 執行 `bbgu session-status`。只讀取本機狀態，不會啟動瀏覽器或檢查網站登入。

| 回覆 | 如何處理 |
| --- | --- |
| `single_connection` | 目前預設模式。可在同一 MCP 連線接續查詢，CLI 使用 `--continue`。更新外掛不會自行開啟共用功能。 |
| `inactive` 或 `idle` | 共用模式沒有可沿用的受管視窗。下次需要網站時由本人登入。 |
| `window_open` | 有可用視窗。下一次已核准操作會在新分頁確認登入。 |
| `session_busy` | 本人仍在操作或核對。請先完成該筆，另一請求不會排隊。 |
| `session_recovery_required` | 先確認版本與原回執。本人關閉殘留專用視窗後，在互動終端使用 `bbgu session-recover --confirmed-closed`。仍有管理程序持鎖時會拒絕復原。 |

CLI 刪除或變更取得 requestId 後可用 `bbgu removal-result --id <request-id>` 核對。MCP 使用原本的回執工具。關頁不代表已送出。全部工作完成後關閉整個專用視窗。

僅完成[來源隔離驗收](../../SECURITY.md#共用專用-chrome-的啟用界線)的安裝可進入[跨對話人工驗收](../../openspec/changes/add-cancel/browser-checklist.md)。2026-12-14 僅[本次 macOS Codex 桌面本機 Ask for approval 配置](../../openspec/changes/add-shared-browser-session/platform-4.2.md)通過 4.2。通過後仍需另行啟用共用才能進行 4.3。

### 使用 BBGU 本身進行 4.2 驗收

依[離線驗收清單](../../openspec/changes/add-shared-browser-session/acceptance.md)操作。驗收期間僅啟用具名的虛構查詢。本人使用安裝副本的 CLI 執行 `acceptance start` 與 `acceptance stop`，每次切換後開新對話。正式共用模式仍需另行驗收。

離線驗收請使用本人終端的 `node "$BBGU" acceptance status`。chromeTracked 代表仍有程序紀錄。若顯示 session_recovery_required，確認所有專用視窗已關閉後才執行 `node "$BBGU" acceptance recover`。復原可能結束經核對的殘留專用 Chrome。若身分不符或逾時，保留紀錄並停止，勿批次關閉 Chrome。

新版候選包預設共用停用。此項檢查只適用於共用停用時。確認已退出離線模式後，可用 `bbgu session-access-check` 檢查共用路徑。它只在停用設定下嘗試建立一個空檔，建立成功即移除。本人終端預期 caller=allowed，專案外一般工具應為 caller=denied，兩者均須 shared=disabled。這項指令不切換模式。詳見[驗收紀錄](../../openspec/changes/add-shared-browser-session/platform-4.2.md)。

## 從開發專案管理已驗收的共用設定

在 BBGU 專案目錄執行以下指令。管理指令不會開啟瀏覽器、登入或提交案件。

| 指令 | 行為 |
| --- | --- |
| `npm run session:status` | 讀取已安裝副本的設定。enabled 表示共用設定，verified 表示本次可核對的建置及環境符合 4.2 紀錄。 |
| `npm run session:enable` | 確認已退出離線驗收、沒有使用中或待復原的專用工作階段。本人核對 macOS 對話框後再檢查一次並啟用。 |
| `npm run session:disable` | 關閉最後一個專用視窗後，將安裝副本切回單連線。再次安裝相同建置仍停用。 |

啟用後開新對話，使用已驗收的本機 Ask for approval 配置。本人終端的已安裝 CLI 執行 `session-status`，沒有視窗時預期為 inactive。一般工具收到 session_access_denied 時應停止，不得為了接續操作而提權。

`npm run update:codex` 先安裝停用的候選包。只有原本啟用，且前後安裝的建置、完整封裝、宿主及權限核對均通過時才恢復。更新中斷後先執行 session:status。若 verified=false，請停止使用共用並重新驗收 4.2。管理工具不會持續監控宿主的對話層權限。若手動更換權限模式，請先停用共用，另行驗收。
