# Register 正式站啟動與人工交接

## Why

Register 的離線對話已驗證首次設定及跨對話重用。接入正式站前，需要定義如何交付已確認的申請指示、何時保存本機紀錄，以及誰持有及操作啟動後的 Chrome。

## What Changes

- 未提供機構代碼或僅有部分機構資訊時，由 Register Skill 先查公開來源，將全名、縣市、行政區、可用地址與代碼等線索集中在一次確認。正式站仍核對唯一相符的機構。
- 分別取得啟動本機網頁自動化與保存本次申請的本人同意。指示交付本機應用程式後立即保存原申請及其識別碼。紀錄表示本次已交付的申請意圖，送審結果依原有核實規則另行記錄。
- **BREAKING** 正式站 Register MCP 回傳的是本機應用程式接手與本機紀錄的結果。接手後由本機 CLI 持有專用 Chrome 並執行共用 Workflow，宿主及 MCP 的呼叫生命週期不再控制瀏覽器。進入 `ready_for_review` 後系統不自動關閉 Chrome，由本人核對、送審及自行關窗。
- 首輪沿用已通過隔離驗收的 macOS Codex 本機 **Ask for approval** 配置。正式站驗收到人工預覽。

## Capabilities

### New Capabilities

### Modified Capabilities

- `register`：公開來源查找、本人確認、MCP 啟動與正式站人工交接。
- `portal-browser`：本機工作流持有 Chrome 的生命週期，以及預覽與中斷時的工作界線。
- `local-records`：啟動時保存申請意圖，與核實的正式送審資料分開。

## Impact

涉及共用 Register Skill、stdio MCP、固定的本機 CLI 啟動入口、案件紀錄及現有 Playwright Workflow。此變更提供 [add-platform-packaging 1.1](../add-platform-packaging/tasks.md#1-實作與驗收) 的正式站驗收契約，並沿用 [add-local-interfaces 1.1](../add-local-interfaces/tasks.md#macos-codex-020-桌面實測) 的宿主隔離結果。
