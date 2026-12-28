## Why

原先常用資格只有代碼。變更時即使能定位原案，也可能在移除原案後才發現新機構資料不全。

## What Changes

- 使用本人選擇保存的單一機構名單，取消兩項歷史門檻。查詢、納管、設定、登錄與變更共用辨識原則。
- 先核對變更後每家目標機構及時段，再移除原案。保留重登失敗的階段。

## Capabilities

### Modified Capabilities

- local-records：設定與案件分開，舊資料相容。
- register：本機優先與當次使用。

### New Capabilities

無。同步調整既有進行中的機構辨識及變更規格。

## Impact

影響本機 SQLite、CLI、MCP、Skill、變更人工驗收及安裝版補驗。既有案件不自動轉存為設定。
