## Purpose

優先讀 SQLite；未核准、無紀錄或指定重查時查平台並更新本機。本能力規範支援人員本人使用本機報備工具時可觀察的結果，並定義各入口共同遵循的資料處理與人工核對界線。

## ADDED Requirements

### Requirement: 來源選擇

BBGU SHALL 優先讀 SQLite；未核准、無紀錄或指定重查時查平台並更新本機。

#### Scenario: 已核准快取

- **WHEN** 一般詢問已有核准紀錄
- **THEN** 回覆本機上次查詢結果；明確要求重查時登入後自動查詢並更新

### Requirement: 案件摘要與明細

BBGU SHALL 每個案件對 Agent 提供由 BBGU 產生且不含原始案號的本機案件識別碼、申請進度與送審日期。完整案件編號及明細留在本機，供本人查閱及程式核對。

#### Scenario: 一案五日

- **WHEN** 平台列表一案的送審日期為 1151104，明細涵蓋五天
- **THEN** 摘要為一筆，送審日判為 2026-11-04，五個實際支援日可供防重及常用統計

### Requirement: 同步去重

BBGU SHALL 跨頁核對案件，另存查詢時間與案件狀態。

#### Scenario: 送件後不確定

- **WHEN** 查不到唯一可核實的案件
- **THEN** 保留待確認，避免推定送審成功或自動重送

### Requirement: 登入與查詢停點

BBGU SHALL 查詢需要驗證時等待本人登入，完成驗證後自動按查詢。

#### Scenario: 再次查到審核中或外部手動送件

- **WHEN** 再次查到審核中或外部手動送件
- **THEN** 回填 SQLite，日後依最新進度決定是否再查，送件統計去重。

### Requirement: 獨立業務入口

BBGU SHALL 提供 case-query Skill、對應 MCP 業務工具與專屬 Playwright 工作流。

#### Scenario: 使用者啟動案件查詢

- **WHEN** 使用者要求案件查詢
- **THEN** case-query Skill 呼叫對應業務工具，CLI 與 MCP 共用該工作流及人工停點。

### Requirement: 查詢範圍與摘要

BBGU SHALL 只同步查詢範圍內的案件。為防重得在本機瀏覽明細並核對機構與實際支援日。

#### Scenario: 取得多筆案件

- **WHEN** 需要呈現查詢結果
- **THEN** 每案向 Agent 輸出限本機案件識別碼、申請進度、送審日期；共通摘要可含筆數、資料來源及錯誤狀態。
