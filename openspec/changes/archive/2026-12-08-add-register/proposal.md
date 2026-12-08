# 登錄

## Why

依本次提供的支援日期、機構及時段準備登錄，讓使用者在專用 Chrome 核對。

## What Changes

本功能提供獨立的 `register` Skill 與對應的 Playwright 工作流，由受控 MCP 工具串接；本機 CLI 共用該工作流。

宿主模型可提供圖片辨識結果，宿主的日曆連接器可提供已授權的行程資料。BBGU 驗收從收到班表資料後的核對、設定與登錄開始。

本版交付「登錄」的單筆申請，以「持續」逐筆輸入連續時段，準備至人工預覽。平台的「間斷」、「選擇」及附件繳交排除於本次交付。

## Capabilities

### New Capabilities

- `register`：登錄。

### Modified Capabilities

## Impact

驗收條件見[能力規格](specs/register/spec.md)，實作進度由[工作清單](tasks.md)追蹤。
