# BBGU 實作計畫

先交付本機 CLI 的單筆登錄流程，再讓 macOS Codex 本機模式以自然語言使用同一流程。完整交付涵蓋四個私下安裝客戶端、macOS 與 Windows，以及四個 Skill。

本文件維護跨模組的階段順序與交付條件。個別任務、完成狀態、前置工作及驗收細節由 [OpenSpec](openspec/README.md) 維護。

## 開發階段

| 階段 | 關鍵前置條件 | 交付檢查點 | OpenSpec 工作清單 |
|---|---|---|---|
| 1. 核心起點 | 使用者可與核心建置並行錄製首份登錄案例。 | 本機 CLI 可建置並啟動可見專用 Chrome。 | [瀏覽器](openspec/changes/archive/2026-12-07-add-portal-browser/tasks.md)、[登錄](openspec/changes/archive/2026-12-08-add-register/tasks.md) |
| 2. 本機資料與查案 | 核心建置可用。實站單頁查案驗證依賴本人核對的頁面資訊。 | 以虛構資料驗證 SQLite、設定、歷史查詢、防重及時段衝突。 | [本機紀錄](openspec/changes/archive/2026-12-07-add-local-records/tasks.md)、[案件查詢](openspec/changes/add-case-query/tasks.md)、[登錄](openspec/changes/archive/2026-12-08-add-register/tasks.md) |
| 3. 首個 CLI 登錄 | 專用 Chrome、紀錄與查案基礎已就緒，本人已交付審查過的去識別化定位資訊。 | 單筆申請以「持續」輸入已確認的時段，附件留白，準備到人工預覽。能核對人工修改與中斷狀態，結果不明時保留待確認。 | [登錄](openspec/changes/archive/2026-12-08-add-register/tasks.md) |
| 4. 首個桌面登錄 | CLI 登錄可用。使用 macOS Codex 本機模式的內建 Ask for approval，先以虛構資料核對本機 MCP 與宿主隔離。 | 首個桌面套件可用自然語言準備登錄。正式站驗收到人工預覽，且僅用於隔離已通過的配置。 | [本機介面](openspec/changes/add-local-interfaces/tasks.md)、[登錄](openspec/changes/archive/2026-12-08-add-register/tasks.md)、[平台封裝](openspec/changes/add-platform-packaging/tasks.md) |
| 5. 其餘業務 | 查案與共用介面已就緒。撤案與註銷可用後，再驗證涉及撤案的變更流程。 | 單頁案件查詢、撤案／註銷及變更已可由共用流程處理。正式送件與不可逆操作由本人完成。 | [案件查詢](openspec/changes/add-case-query/tasks.md)、[撤案與註銷](openspec/changes/add-cancel/tasks.md)、[變更](openspec/changes/add-change/tasks.md) |
| 6. 私下發佈 | 四個業務流程可由共用介面使用。 | Setup、Doctor 與兩種安裝包完成跨系統驗收。macOS ChatGPT Work 本機模式與 Windows 桌面 Codex 本機模式在本階段各自驗收。 | [本機介面](openspec/changes/add-local-interfaces/tasks.md)、[平台封裝](openspec/changes/add-platform-packaging/tasks.md) |

後續的[多頁案件查詢](openspec/changes/add-case-query-pagination/tasks.md)待本人有多頁結果時啟動，可獨立於階段 5 交付。

每階段結束時，核對對應的建置與測試結果，並在 OpenSpec 任務中記錄仍待本人或實機驗證的項目。

## 共用工作階段 4.3 完成後

- [ ] 將開發專案升級至 Node 26。先核對官方支援週期與安全公告，選定修補版本，更新 engines、依賴鎖檔與建置環境，驗證 SQLite、CLI、MCP 及封裝相容性。若一併切換已安裝的執行環境，先停用共用，重新驗收 4.2 並更新 Node 路徑與摘要，再驗證 4.3 的登入沿用與人工停點。追蹤[共用工作階段驗收](openspec/changes/add-shared-browser-session/tasks.md)。
