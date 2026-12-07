# 共用 Chrome 工作階段

## Context

用可見的專用 Chrome，由本人完成身分驗證與預覽後編輯。

## Goals / Non-Goals

此共用能力提供給業務工作流與平台入口使用。

## Decisions

- 單一 Node.js、strict TypeScript 專案搭配 Playwright Library／Test、MCP SDK。CLI 和 stdio MCP 都呼叫 src/workflows；平台各自提供 manifest，避免各端各寫一套頁面邏輯。Skill 負責意圖、參數、分組、錯誤解讀；固定業務驗證在程式層。
- src/browser 管理專用非持久化 Chrome 工作階段與共用工作階段鎖。優先 role、label、text，必要時才用 CSS。重用已知頁面動作，逐步檢查預期狀態。正式入口為 https://euservice.mohw.gov.tw/Home/Index 。首份定位依本人已審查的 Codegen 副本建立。
- 建置契約為 npm ci、npm run build、npm test、npm run test:integration、npm run setup、npm run doctor、npm run package。Node 及 SDK 版號由相容性實測後鎖定。替身可驗規則、異常與資料完整性；實際 locator 與宿主機權限另需整合驗收。

## Risks / Trade-offs

- 正式查案與分頁定位可能未含在首份錄製中。用本人提供的核對資料驗證，取得依據前保持待驗。

## 操作細節與驗收依據

macOS 和 Windows 使用 Playwright Library 啟動可見的 Google Chrome，為每次工作建立獨立的非持久化 BrowserContext。所有本機入口共用工作階段鎖。每次從空白瀏覽狀態開始，由本人重新登入。本人完成登入、OTP 或其他驗證；僅在可辨識的預期頁面繼續。操作採 role、label、文字等穩定定位方式；對載入設時限並核對關鍵結果。未知頁面或人工導覽造成狀態不符即停止。
提供已知頁面專用能力供 Workflow 呼叫。正式組態停用 Screenshot、Trace、HAR、敏感 Debug Log。開發用 Codegen 僅針對獲准的非敏感內容。錯誤回報為步驟與原因代碼。
驗收涵蓋登入期間暫停自動填表與點擊，以及回傳待預覽後由本人在同一 Chrome 視窗補備註、親自送件及自行關窗。程序中斷保留待核對狀態，下一次執行先核對。禁止向 Agent 開放頁面物件、Cookie、程式碼執行、任意點擊或偵錯介面。

《醫事人員報備支援操作手冊》v0.3 第 1 頁列出健保卡、醫事人員卡及無卡登入。插卡路徑需由本人確認 HCA 元件可用，無卡路徑則由本人確認所需的彈出視窗可以開啟。這些是人工登入的操作依據，所用路徑及實際畫面在整合驗收記錄。

### 瀏覽資料留存

瀏覽器暫存資料置於專案及安裝包外。BBGU 不匯出可供下次載入的瀏覽器儲存狀態，並在專用 Chrome 停用下載。本人關窗後清理當次工作階段。意外中止可能留下暫存檔，驗收要分別檢查執行中、正常關窗後及意外中止後的一般工具可讀檔案。用虛構 Cookie、Session Token、網站本機儲存與表單及案件欄位做對照，包含檢查適用的瀏覽器資料庫與快取、診斷及除錯產物。SQLite 的業務紀錄依本機介面規格管理。

### Codegen 錄製與人工審查
本人在 Repository 外的私人目錄錄製。從空白頁關閉錄製後自行登入，到達登錄頁再開始錄；在送審前預覽頁停止。原始碼可能含有表單值、locator 中的姓名或案件資料、URL 參數與本機路徑。原檔由本人保管；本人逐行審查並去識別化副本，再主動交付。Agent 僅接收該副本。驗收時核對副本保有固定介面文字與操作順序，已移除私人值與登入動作。
