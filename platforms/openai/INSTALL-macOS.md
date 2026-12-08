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
4. 本次驗收到人工預覽即可。核對完成後，請關閉整個 BBGU 專用 Chrome 視窗。關窗釋放工作階段後，才能開始下一次登錄。
