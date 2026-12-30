# BBGU 需求與模組規格
本頁索引八項能力。各 change 的 spec.md 定義行為，design.md 記錄設計與操作細節，tasks.md 追蹤實作與驗收。

## 目的與交付
支援人員本人可透過自然語言準備、查詢、變更與註銷衛福部報備支援案件。在本機可見的專用 Chrome 內完成身分驗證與最終送件。首個桌面驗收組合為 macOS＋ChatGPT Desktop。私下安裝目標包括 Antigravity CLI、Antigravity App、Codex CLI、ChatGPT Desktop；作業系統涵蓋 macOS、Windows。公開上架、手機、雲端 MCP、自動送審與本機模擬網站均排除於本次交付。

## 模組索引及相依
|模組規格|提供能力|依賴|
|---|---|---|
|[local-records](specs/local-records/spec.md)|本機紀錄與設定|無|
|[portal-browser](specs/portal-browser/spec.md)|專用 Chrome 與受控頁面動作|無|
|[case-query](specs/case-query/spec.md)|查案、同步與送審結果核對|records、browser|
|[institution-resolution](specs/institution-resolution/spec.md)|機構查找與本人確認|無|
|[register](specs/register/spec.md)|準備登錄|query、records、browser|
|[change](changes/add-change/specs/change/spec.md)|刪除或撤案後重新登錄|query、records、browser、register、cancel|
|[cancel](changes/add-cancel/specs/cancel/spec.md)|準備撤案或註銷|query、records、browser|
|[local-interfaces](changes/add-local-interfaces/specs/local-interfaces/spec.md)|CLI 與 MCP stdio 業務入口|各 workflow|
|[platform-packaging](changes/add-platform-packaging/specs/platform-packaging/spec.md)|Skills、安裝包、Setup、Doctor|interfaces|

[共用專用 Chrome](changes/add-shared-browser-session/tasks.md) 追蹤跨對話、CLI 接續與逐平台驗收。[補驗範圍判定](specs/session-revalidation/spec.md) 定義既有證據的沿用條件。

## 技術與開發順序
以單一 Node.js／TypeScript 專案維護。先以 SQLite 和受控瀏覽器介面完成查案基礎與 Register，再接入 CLI、MCP SDK 和 Register Skill，在第一個桌面環境驗收。其餘工作流共用同一基礎。最後驗證兩種封裝在四個客戶端的私下安裝。Node 與 SDK 的確切版號由實作階段的相容性測試和 lockfile 固定。
目錄採 src/records、src/browser、src/workflows、src/mcp、src/cli、skills、platforms、scripts、tests；dist 為建置產物。
以下為後續實作應提供的命令契約：
~~~sh
npm ci
npm run build
npm test
npm run test:integration
npm run setup
npm run doctor
npm run package
~~~
程式使用 strict TypeScript；函式用動詞開頭、業務狀態用 discriminated union。例：
~~~ts
type SubmissionResult =
  | { status: "ready_for_review"; runId: string }
  | { status: "pending_verification"; runId: string }
  | { status: "submitted"; runId: string };
~~~

## 驗收層次
以虛構資料、暫存 SQLite 及可替換的瀏覽器動作測試替身驗證業務邏輯。Playwright Test 執行測試；此階段不建模擬網站。替身測試無法證明正式頁面 locator 正確。由本人在可見 Chrome 上針對實際需要的案件進行人工整合驗收，先驗到預覽；若本人自行送出，再核對最終內容與紀錄。環境檢查與一般測試不可觸發真實送件。未實際驗證的平台或頁面應標示待驗。

## 共用核心的第一份工作流程
先建立可由本機 CLI 驗證的共用自動化核心。第一份 Register 網頁操作依據由本人在專案外錄製並人工審查。開發者只使用本人主動提供的去識別化副本。首版登錄驗收從人工登入後的單筆申請開始，以「持續」逐筆新增已確認的連續時段，附件留白，最後交給本人預覽。「間斷」、「選擇」與附件繳交排除於本次登錄交付。

## 操作邊界
- 必須執行：在程式層驗證輸入、案件狀態及人工停點；保留實際送審結果。Agent 透過具名 MCP 工具查詢歷史及設定，正式站啟用取決於宿主隔離實測。
- 先向本人確認：不確定的時段、受撤案影響的日期、Codegen 內容的交付；由本人操作正式送審、撤案或註銷的最後一步。
- 禁止行為：讀取或提交未經本人審查的原始錄製檔、將憑證放入專案、向 Agent 暴露原始 DOM 或自動執行正式送審。

## 訪談範圍與待核實項目

本版由單一本機使用者操作；日曆事件、機構別名及班別依本人提供或授權取得。RAG／向量資料庫、多 Agent 協作、集中管理、AI 自主探索正式網站與自動修改流程以因應改版皆延後。未要求獨立匯出 Skill。首次驗收採用本版已核准的 macOS＋ChatGPT Desktop。訪談早期提及 macOS＋Codex Desktop；兩者名稱及實機驗收紀錄應分開。
