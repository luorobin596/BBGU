## Purpose

CLI 與本機 stdio MCP 使用同一業務契約，檢查 Schema、權限與允許操作。本能力規範支援人員本人使用本機報備工具時可觀察的結果，並定義各入口共同遵循的資料處理與人工核對界線。

## ADDED Requirements

### Requirement: 共用受控入口

BBGU SHALL CLI 與本機 stdio MCP 使用同一業務契約，檢查 Schema、權限與允許操作。

#### Scenario: 不合法工具輸入

- **WHEN** 呼叫者傳入無效參數或要求任意頁面操作
- **THEN** 不操作網站；回傳最小化結構化結果，不向 Agent 提供 DOM、截圖、憑證或任意腳本

### Requirement: 具名查詢與受控設定

BBGU SHALL 僅透過具名 MCP 業務工具向 Agent 提供歷史與設定，限制查詢範圍及回應欄位。寫入必須經具名受控工具。

#### Scenario: 查閱常用班別

- **WHEN** Agent 需補齊已確認機構的班別
- **THEN** 具名查詢只提供該機構允許的設定欄位，完整紀錄與 SQLite 留在本機

#### Scenario: 修改常用班別

- **WHEN** 本人明示更新一家機構的班別
- **THEN** 工具只更新已確認目標

### Requirement: 正式站宿主隔離

BBGU SHALL 僅在實測通過的客戶端、執行模式、作業系統與權限配置啟用 Agent 的正式站工作流。

#### Scenario: 隔離尚未通過

- **WHEN** 宿主尚未實測，或 Agent 的檔案、終端、瀏覽器工具可直接讀寫 SQLite、存取 Chrome Profile 或操作專用 Chrome
- **THEN** 該配置僅可使用無正式站副作用的測試與診斷，正式站可由本人直接操作本機 CLI

### Requirement: 重入與未知結果

BBGU SHALL 同一意圖由多個入口同時執行或重試時，工作流程須防止重複申報。

#### Scenario: 兩入口同時準備同案

- **WHEN** 既有流程正在執行或送件結果待確認
- **THEN** 核對既有狀態；不再啟動第二份同案送件

### Requirement: 交接識別與診斷輸出

BBGU SHALL 以不含敏感資料的執行識別回傳 ready_for_review，保持同一 Chrome 工作階段。

#### Scenario: CLI 或 MCP 觸發相同業務流程

- **WHEN** 完成填表或遇到上游錯誤
- **THEN** 兩入口得到一致的業務狀態。MCP 的 stdout 限協議傳輸，成功、錯誤、逾時與日誌均僅輸出允許欄位。
