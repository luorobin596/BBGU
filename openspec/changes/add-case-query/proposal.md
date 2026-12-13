# 案件查詢

## Why

優先讀 SQLite；未核准、無紀錄或指定重查時查平台並更新本機。

## What Changes

本功能提供獨立的 `case-query` Skill 與對應的 Playwright 工作流，由受控 MCP 工具串接；本機 CLI 共用該工作流。

本次交付單頁列表及明細。自動換頁由後續 `add-case-query-pagination` 追蹤。

## Capabilities

### New Capabilities

- `case-query`：案件查詢。

### Modified Capabilities

## Impact

驗收條件見[能力規格](specs/case-query/spec.md)，實作進度由[工作清單](tasks.md)追蹤。
