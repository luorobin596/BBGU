# 開發與交付腳本

預留給 Setup、Doctor 與套件封裝腳本。相關實作與驗收由平台封裝變更追蹤。

- [平台封裝工作清單](../openspec/changes/add-platform-packaging/tasks.md)
- [現有 npm 指令](../package.json)

- [封裝前檢查](package-preflight.mjs)。建置後執行 `node scripts/package-preflight.mjs <新目錄>` 可產生離線驗證用內容。
