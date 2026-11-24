## Purpose

審核中走撤案；已核准走註銷。依核實的原案讓本人在最後一步操作。本能力規範支援人員本人使用本機報備工具時可觀察的結果，並定義各入口共同遵循的資料處理與人工核對界線。

## ADDED Requirements

### Requirement: 撤案與註銷選擇

BBGU SHALL 審核中走撤案；已核准走註銷。依核實的原案讓本人在最後一步操作。

#### Scenario: 選取不唯一或狀態改變

- **WHEN** 目標不能唯一核實或案件狀態不再適用
- **THEN** 停止並請本人確認，避免處理錯案

### Requirement: 最終結果核對

BBGU SHALL 僅於平台明確確認後更新案件歷程。

#### Scenario: 本人取消或連線中斷

- **WHEN** 本人離開確認畫面或最後確認後失去回應
- **THEN** 取消操作不記成功；未知結果先查案，避免重試造成重複作用

### Requirement: 獨立業務入口

BBGU SHALL 提供 cancel Skill、對應 MCP 業務工具與專屬 Playwright 工作流。

#### Scenario: 使用者啟動撤案與註銷

- **WHEN** 使用者要求撤案與註銷
- **THEN** cancel Skill 呼叫對應業務工具，CLI 與 MCP 共用該工作流及人工停點。

### Requirement: 最終確認前交接

BBGU SHALL 列出受影響的支援日期並交由本人在同一 Chrome 視窗執行最後確認。

#### Scenario: 本人完成最終操作

- **WHEN** 平台明確確認案件結果
- **THEN** 更新本機歷程，向對話回傳必要狀態。
