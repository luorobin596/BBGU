# 共用瀏覽器重新驗收範圍

## Why

4.2 目前綁定整包內容。調整對話格式也會使已驗收安裝無法沿用資格。

## What Changes

- 將純指引更新、業務程式變更及隔離相關變更分開判定，提供可追查的原因。
- 保留完整性與權限檢查，限制可沿用資格的更新來源與範圍。

## Capabilities

### New Capabilities

- `session-revalidation` 管理更新前後 4.2 證據的適用範圍。

### Modified Capabilities

沿用共用瀏覽器的啟用與操作核准流程。

## Impact

涉及封裝、更新腳本、session 管理、SECURITY.md 與 4.2 驗收紀錄。先比對既有證據，依差異決定是否補驗。
