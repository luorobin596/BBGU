# BBGU 技術設計

| 選擇 | 理由 |
|---|---|
| Node.js 24、strict TypeScript、npm | CLI 與 MCP 共用型別、編譯和依賴。套件版本由 `package.json` 與 lockfile 記錄。 |
| Playwright Library、Playwright Test | Library 控制本機的可見 Chrome。測試涵蓋業務、資料及介面。開發錄製由本人審查後才提供去識別化副本。 |
| MCP SDK、stdio | 本機宿主啟動同源的業務工具。平台差異集中在 manifest 和啟動設定。SDK 版本在 MCP 階段依相容性驗證。 |
| SQLite | 以本機交易保存案件、執行狀態與機構設定，供查重、結果核對及後續查詢。驅動在儲存層實作時決定。 |

資料目錄預計採 macOS 的 `~/Library/Application Support/BBGU/` 與 Windows 的 `%LOCALAPPDATA%\BBGU\`。其中 `records/` 保留 SQLite。專用 Chrome 使用非持久化工作階段，暫存檔置於專案與安裝包外。Setup 初始化，Doctor 檢查相依、Chrome、MCP 與資料權限。安裝與操作手冊之後放入 `docs/`。

Playwright 採具名的頁面動作，優先使用角色、標籤和文字定位。身分驗證及送件前停點由 Workflow 管理；Codegen 用於開發取樣。各工作流程的設計與驗收見 [OpenSpec](openspec/README.md)。
