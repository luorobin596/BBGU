# 變更與重新登錄工作清單

## 1. 實作與驗收

- [ ] 1.1 已核准案件禁止變更、撤銷、註銷或刪除。未送審刪除整筆申請，審核中申請撤案。變更時間或地點均先核實原案已移除，再重新登錄，保留其餘班次。驗收本人登入、單選查詢、整案人工停點、取消及中斷恢復、同一工作階段連續操作。
  規格依據：[change](specs/change/spec.md)、[cancel](../add-cancel/specs/cancel/spec.md)、[register](../../specs/register/spec.md)
  前置工作：[register 1.5](../archive/2026-12-08-add-register/tasks.md)、[cancel 1.1](../add-cancel/tasks.md)。預估範圍：src/workflows/change.ts、src/browser/change.ts、src/mcp/tools/change.ts、skills/change/SKILL.md、tests/change.spec.ts。

2026-12-13 已依錄製接上共用 CLI、具名 MCP 與人工確認。離線測試涵蓋單選回查、核准鎖定、整案處理與重登。實站停點、結果證據、登入沿用與跨入口比對仍待[本人驗收](../add-cancel/acceptance.md)。

## 2. 第一階段工具選擇

- [x] 2.1 明確定義變更 Skill 的原案定位情境及選後意圖。

## 3. 第二階段原案選擇

- [x] 3.1 選後延續變更並重查唯一目標及操作資格。
- [ ] 3.2 完成 S5 變更選案人工驗收。

## 4. 變更與重登資格一致性

- [x] 4.1 驗證本人核實及原生案均先移除、核實後才重登，停止時保留原案。
- [ ] 4.2 S5 實站驗收本人核實 C 班改 A 班，保留其他班次與互斥。

離線驗證見 tests/managed-eligibility.spec.ts、tests/cancel-change.spec.ts 與 tests/removal-summary.spec.ts。完整測試 204 通過、3 略過。正式站結果另記於 add-cancel/browser-checklist.md。
