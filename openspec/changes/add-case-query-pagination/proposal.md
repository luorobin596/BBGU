# 案件查詢分頁

## Why

超過一頁的案件需要逐頁核對，才能確認查詢範圍完整。待本人有多頁案例可走查時啟動。

## What Changes

讓 BBGU 查詢流程依已核實的控制項換頁，核對末頁、總筆數與重複案號。

## Capabilities

### Modified Capabilities

- `case-query`：增加多頁查詢行為。以單頁查詢交付為基礎。

## Impact

影響 CLI 與 MCP 共用的查詢流程。本項不在單頁查詢的提交、驗收或歸檔條件內。
