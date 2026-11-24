# 本機 CLI 與 MCP 介面

## Context

CLI 與本機 stdio MCP 使用同一業務契約，檢查 Schema、權限與允許操作。

## Goals / Non-Goals

此共用能力提供給業務工作流與平台入口使用。

## Decisions

- 單一 Node.js、strict TypeScript 專案搭配 Playwright Library／Test、MCP SDK。CLI 和 stdio MCP 都呼叫 src/workflows；平台各自提供 manifest，避免各端各寫一套頁面邏輯。Skill 負責意圖、參數、分組、錯誤解讀；固定業務驗證在程式層。
- mcp 與 cli 是薄介面。驗證工具輸入 Schema 與網站回應；stdio stdout 限協定資料，錯誤按步驟與代碼遮蔽。Google 日曆由使用者授權的 Agent 讀取，私人原始資料不傳給網站工作流程。

## Risks / Trade-offs

- 同帳號的終端、檔案與瀏覽器工具可能直接存取資料或專用 Chrome。以實際宿主權限驗證並記錄各配置的結果，只有通過者可啟用 Agent 正式站流程。

## 操作細節與驗收依據

CLI 與 stdio MCP 共用業務 Workflow。暴露四類高階業務操作及命名明確的機構／班別設定工具。驗證輸入 Schema、操作權限、時段格式與可接受狀態。禁止任意 SQL 寫入、DOM 讀取、JavaScript、任意點擊及最終送審工具。
人工交接回傳 ready_for_review 與不含敏感資訊的執行識別；本機程序持有瀏覽器到本人結束或交接中斷。避免 MCP 呼叫返回時提早關窗。stdout 僅作協議傳輸；錯誤及診斷只輸出允許欄位。上游錯誤不得直接透傳。
驗收：CLI 與 MCP 對同一輸入得到相同案件狀態；非法參數不操作網站；測試敏感字串在成功、逾時、例外及日誌均無外洩；具名查詢只回傳允許欄位，具名寫入只更新已核對目標。實測 Agent 的其他工具無法直接讀寫 SQLite、存取 Chrome Profile 或控制專用 Chrome。
