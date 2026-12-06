# 本機 CLI 與 MCP 介面

## Context

CLI 與本機 stdio MCP 使用同一業務契約，檢查 Schema、權限與允許操作。

## Goals / Non-Goals

此共用能力提供給業務工作流與平台入口使用。

## Decisions

- 單一 Node.js、strict TypeScript 專案搭配 Playwright Library／Test、MCP SDK。CLI 和 stdio MCP 都呼叫 src/workflows；平台各自提供 manifest，避免各端各寫一套頁面邏輯。Skill 負責意圖、參數、分組、錯誤解讀；固定業務驗證在程式層。
- mcp 與 cli 是薄介面。驗證工具輸入 Schema 與網站回應；stdio stdout 限協定資料，錯誤按步驟與代碼遮蔽。Google 日曆由使用者授權的 Agent 讀取，私人原始資料不傳給網站工作流程。
- 桌面 Plugin 直接啟動本機 stdio MCP。MCP 在宿主的原對話用確認表單（MCP elicitation）顯示待核准請求的識別碼、機構及前後值。只接受該次表單回傳的本人核准，再從 BBGU 安裝副本啟動固定的一次性寫入 CLI。程序使用現有 OS 帳號，終端指令的權限提升與手動啟動均不屬於此流程。Unix socket 診斷試作保留作為歷史驗證基準。
- 待核准請求綁定建立時的規格化內容、請求識別碼及紀錄版本。收件檔視為不受信任，開表單及核准後執行都須比對原請求，避免以相同識別碼重新載入改過的內容來取得核准。拒絕、取消、逾時或確認失敗後，同一請求不可重開表單。核准僅供當次執行；CLI 在同一 SQLite 交易核對紀錄版本、更新並存入結果。已提交的結果可依識別碼讀回。
- 一般終端與檔案工具的寫入範圍須排除同一份 SQLite 和 BBGU 實際載入的程式、依賴及安裝副本。宿主須允許 MCP 顯示本人確認表單並由 BBGU 啟動固定的寫入 CLI。命令層預檢與目標桌面工作階段的實測分別記錄。

## Risks / Trade-offs

- 一般終端與檔案工具可能讀到工作區外的瀏覽器暫存檔。由 BBGU 使用非持久化專用 Chrome 工作階段保護瀏覽資料，驗收檢查可讀檔案中的資料內容與 SQLite 的寫入限制。Browser Use 與 Computer Use 開關和視窗控制由宿主及使用者管理，超出 BBGU 的驗收範圍。
- macOS 與 Windows 的桌面 Codex 本機模式，以及 macOS 的 ChatGPT Work 本機模式適用 SQLite 唯讀例外。一般工具可能看到完整案件編號等 MCP 回應未提供的欄位。MCP 仍依各工具契約限制回應欄位。

## 操作細節與驗收依據

CLI 與 stdio MCP 共用業務 Workflow。暴露四類高階業務操作及命名明確的機構／班別設定工具。驗證輸入 Schema、操作權限、時段格式與可接受狀態。禁止任意 SQL 寫入、DOM 讀取、JavaScript、任意點擊及最終送審工具。
人工交接回傳 ready_for_review 與不含敏感資訊的執行識別；本機程序持有瀏覽器到本人結束或交接中斷。避免 MCP 呼叫返回時提早關窗。stdout 僅作協議傳輸；錯誤及診斷只輸出允許欄位。上游錯誤不得直接透傳。
驗收時比對 CLI 與 MCP 的案件狀態，確認非法參數不操作網站，並檢查成功、逾時、例外與日誌是否洩漏測試標記。具名查詢僅回傳允許欄位，具名更新需本人明示確認且限已核對目標。一般工具須無法直接寫入 SQLite。瀏覽資料以[共用 Chrome 工作階段](../add-portal-browser/specs/portal-browser/spec.md)的非持久化與敏感資料留存條件驗收。

macOS Codex 本機模式先用內建 Ask for approval 驗收，沿用現有系統權限，並保留唯讀配置的可行性結果和舊 Profile 拒讀試驗結果供比對。在載入診斷 Plugin 的同一工作階段，用同一份虛構 SQLite 驗證一般工具直接讀取、直接寫入遭拒、本人逐筆核准、更新讀回及失效請求的處理。另以虛構資料檢查 Chrome 執行中、本人關窗及意外中止後的暫存檔、快取與產物。專案完成後，依各自的交付配置另行驗收 macOS ChatGPT Work 本機模式與 Windows 桌面 Codex 本機模式。Windows 使用內建 Ask for approval。
