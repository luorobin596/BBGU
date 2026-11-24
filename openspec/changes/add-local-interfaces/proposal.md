# 本機 CLI 與 MCP 介面

## Why

CLI 與本機 stdio MCP 使用同一業務契約，檢查 Schema、權限與允許操作。

## What Changes

提供業務工作流與平台入口共用的受控介面。Agent 透過具名 MCP 工具查閱歷史與設定，正式站需通過宿主隔離驗收。

## Capabilities

### New Capabilities

- `local-interfaces`：本機 CLI 與 MCP 介面。

### Modified Capabilities

## Impact

驗收條件見[能力規格](specs/local-interfaces/spec.md)，實作進度由[工作清單](tasks.md)追蹤。
