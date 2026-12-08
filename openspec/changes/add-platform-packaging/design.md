# 私下安裝與診斷

## Context

Antigravity CLI、Antigravity App、Codex CLI、ChatGPT Desktop 共用同源四份 Skills、MCP 與工作流程。

## Goals / Non-Goals

此共用能力提供給業務工作流與平台入口使用。

## Decisions

- platforms/ 與 scripts/ 建置 dist/ 的兩套私下安裝包。Antigravity 使用 plugin.json 與 mcp_config.json，OpenAI 可攜包使用根目錄 plugin.json 與 mcp.json。公用程式以套件根目錄定位，資料以固定的 OS 使用者資料位置定位；Chrome Profile 的權限分開驗。
- 建置契約為 npm ci、npm run build、npm test、npm run test:integration、npm run setup、npm run doctor、npm run package。Node 及 SDK 版號由相容性實測後鎖定。替身可驗規則、異常與資料完整性；實際 locator 與宿主機權限另需整合驗收。

## Risks / Trade-offs

- 本機執行權限需在各桌面宿主實測。四個客戶端在 macOS、Windows 分項驗收。

## 操作細節與驗收依據

同一份 skills/ 與編譯後 MCP 程式供兩個平台套件使用。每個業務 Skill 說明適用情境、參數、工具、回傳、錯誤與人工停點。頁面 locator 與確定性的業務驗證只在程式維護。
Antigravity 套件以 plugin.json、mcp_config.json、skills/ 及本機執行檔組成，執行 agy plugin validate --strict。OpenAI 可攜格式採根目錄 plugin.json 與 mcp.json，分別通過官方 Schema，stdio 以 Plugin 根目錄解析啟動位置。封裝產物放在 dist。第一版私下提供本機套件或私有倉庫安裝途徑；公開上架不列交付。
Setup 及 Doctor 使用明確入口。Setup 檢查 Node、Chrome、初始化相依套件與獨立 Profile；Doctor 檢查 MCP 啟動、資料權限、Chrome 與平台設定，不做任何申報。套件升級應沿用固定 SQLite 路徑；Profile 與資料庫有獨立的讀取權限。用虛構資料測試 Agent 檔案、終端及瀏覽器工具的有效權限，通過隔離後才啟用正式站。
逐一驗收 Antigravity CLI、Antigravity App、Codex CLI、ChatGPT Desktop 在 macOS 和 Windows 的私下安裝、重啟、列出同一套工具與呼叫無副作用診斷。記錄客戶端版本、安裝途徑與實測結果。第一個端到端案例在 macOS Codex 本機模式以內建 Ask for approval 驗收從文字班表、首次設定到人工預覽，並核對跨對話設定重用。圖片辨識與日曆連線由宿主提供，桌面驗收從提供班表資料開始。正式站案例停在人工預覽。macOS ChatGPT Work 本機模式與 Windows 桌面 Codex 本機模式在最終跨端交付階段各自驗收。
官方參考：https://antigravity.google/docs/build-plugins/ 、https://developers.openai.com/plugins/build/plugins 、https://developers.openai.com/plugins/deploy/desktop-only 。

### 一般使用者的安裝驗收

以未準備開發環境的使用者為例：私下安裝 Plugin → 明確啟動一次 Setup → 檢查 Node 相容性與 Chrome 位置 → 提供或安裝缺少的正式執行相依 → 建立專用 Profile 與資料目錄 → 本人登入 → 完成無申報作用的診斷後可使用。不可依賴安裝 Plugin 時自動執行 shell 或 npm install。故障訊息應指出哪項準備尚未完成。另驗證從本機路徑及私有 GitHub 來源安裝 Antigravity 套件的可行性，按客戶端記錄實測結果。
