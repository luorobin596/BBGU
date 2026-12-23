# 變更

## Why

已核准案件禁止變更、撤銷、註銷或刪除。未送審刪除整筆申請，審核中申請撤案。變更時間或地點均先核實原案已移除，再重新登錄，保留其餘班次。

## What Changes

- 變更與重登依有效進度及全案核實結果判定，BBGU 原生、本人核實及平台核實的案件適用同一資格。

本功能提供獨立的 `change` Skill 與對應的 Playwright 工作流，由受控 MCP 工具串接；本機 CLI 共用該工作流。

## Capabilities

### New Capabilities

- `change`：變更。

### Modified Capabilities

## Impact

驗收條件見[能力規格](specs/change/spec.md)，實作進度由[工作清單](tasks.md)追蹤。

本人要求變更時，以 bbgu_removal_lookup 在本機定位原案。日期、機構及僅查本機是操作條件。選定後延續變更意圖。第一階段驗證工具選擇，第二階段驗證限縮欄位的選案流程。

## 追查操作結果

區分變更中原案移除與重登，讓 Agent 依當前意圖及已有資訊決定追問及工具選擇。
