# 共用 Chrome 工作階段工作清單

## 1. 核心起點

- [x] 1.1 建立 TypeScript 核心建置。在乾淨環境依序執行 `npm ci`、`npm run build` 與 `npm test`，三個命令皆成功才算通過。
  建置契約見[瀏覽器設計](design.md#decisions)。無前置工作。實作範圍為套件設定、TypeScript 與 Playwright 設定、CLI 入口及建置測試。

- [x] 1.2 由 CLI 啟動並管理專用 Chrome 工作階段。以下為原持久化 Profile 版本的驗收基準及歷史結果。
  依賴 1.1。規格依據為[專用 Chrome 工作階段](specs/portal-browser/spec.md#requirement-專用-chrome-工作階段)。預估範圍為 `src/browser/session.ts`、`src/cli/index.ts`、`tests/session.spec.ts`。

  - 首次啟動使用專案外的專用持久化 Profile。人工確認 Chrome 視窗可見、停在空白頁且可操作。
  - 第一個工作階段開啟時，從第二個 CLI 程序啟動同一個 Profile。第二次啟動應回報 Profile 已被使用，第一個視窗仍可操作。
  - 正常關閉第一個工作階段後，再次從 CLI 啟動。應以同一個 Profile 開啟新的可見空白視窗。

  人工走查使用空白頁，記錄測試的作業系統、Chrome 版本與三項結果。人工登入、正式頁面定位與登錄預覽屬後續整合驗收。

  2026-12-01 驗收通過。全套 10 項測試通過，離線工作階段測試使用暫存 Profile 與完整 Chromium。本人在 macOS 26.6.2、Chrome 158.0.8127.37 以 `node dist/cli/index.js session` 確認可見空白頁可操作。第二個 CLI 回報「專用 Chrome Profile 已被使用。」，第一個視窗仍可操作。正常關閉後，以同一 Profile 重新開啟空白頁，Chrome 沙箱提示已消失。

- [x] 1.3 改用非持久化專用 Chrome。由 CLI 和本機工作流共用同一套工作階段管理，保留並行啟動限制。操作完成後在同一可見視窗交接，由本人關窗。每次開啟新工作階段須重新登入。
  依賴 1.2。以離線頁面和虛構 Cookie、網站儲存、表單與案件欄位驗證。檢查執行中、正常關窗及意外中止後的瀏覽器暫存檔與產物，以及重開是否沿用資料。先記錄離線測試與 macOS 實測。各桌面交付配置依 [1.1 驗收順序](../../add-local-interfaces/tasks.md)獨立驗收。
  預估範圍為 `src/browser/session.ts`、`src/cli/index.ts`、`tests/session.spec.ts` 及呼叫工作階段的既有流程。

  雲端離線測試驗證工作階段互斥、正常關閉及兩種程序意外中止後的狀態。macOS 以新版 BBGU 啟動可見 Chrome，完成開窗、本人關窗、強制中止與重開實測。受測可讀檔案、Cookie 資料庫及輸出均未找到虛構標記。正常關窗與強制中止後重新啟動，表單、Cookie、網站儲存及快取均為空。詳見[本機介面驗收紀錄](../../add-local-interfaces/tasks.md#11-實測紀錄)。

雲端離線驗收新增可重跑的執行中、正常關窗、僅終止 Node，以及同時終止 Node 與 Chrome 的檢查。可獨立核對重新啟動、工作階段清空、可讀檔案與 Cookie 資料列。宿主驗收仍依 1.1。
