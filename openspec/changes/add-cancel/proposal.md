# 撤案與註銷

## Why

已核准案件禁止變更、撤銷、註銷或刪除。未送審刪除整筆申請，審核中申請撤案。變更時間或地點均先核實原案已移除，再重新登錄，保留其餘班次。

## What Changes

- 整案移除依有效進度及全案核實結果判定，BBGU 原生、本人核實及平台核實的案件適用同一資格。

- 本人已在平台自行刪除未送審案件時，可經核對及獨立核准補記本機結果，保留歷史並解除原案的防重限制。

本功能提供獨立的 `cancel` Skill 與對應的 Playwright 工作流，由受控 MCP 工具串接；本機 CLI 共用該工作流。

## Capabilities

### New Capabilities

- `cancel`：撤案與註銷。

### Modified Capabilities

## Impact

驗收條件見[能力規格](specs/cancel/spec.md)，實作進度由[工作清單](tasks.md)追蹤。

本人要求刪除或撤案時，以 bbgu_removal_lookup 在本機定位原案。日期、機構及僅查本機是操作條件。選定後延續刪除或撤案意圖。第一階段驗證工具選擇，第二階段驗證限縮欄位的選案流程。
