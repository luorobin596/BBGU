# 刪除與申請撤案工作清單

## 1. 實作與驗收

- [ ] 1.1 已核准案件禁止變更、撤銷、註銷或刪除。未送審刪除整筆申請，審核中申請撤案。變更時間或地點均先核實原案已移除，再重新登錄，保留其餘班次。驗收本人登入、單選查詢、整案人工停點、取消及中斷恢復、同一工作階段連續操作。
  規格依據：[cancel](specs/cancel/spec.md)、[case-query](../add-case-query/specs/case-query/spec.md)
  前置工作：[case-query 1.1](../add-case-query/tasks.md)、[local-interfaces 1.2](../add-local-interfaces/tasks.md)。預估範圍：src/workflows/cancel.ts、src/browser/cancel.ts、src/mcp/tools/cancel.ts、skills/cancel/SKILL.md、tests/cancel.spec.ts。

2026-12-13 已依錄製接上共用 CLI、具名 MCP 與人工確認。離線測試涵蓋單選回查、核准鎖定、整案處理與重登。實站停點、結果證據、登入沿用與跨入口比對仍待[本人驗收](../add-cancel/acceptance.md)。

## 2. 平台手動刪除補記

- [x] 2.1 接續 add-case-query 3.1，實作本人確認、獨立核准、原案核對及本機補記，驗證拒絕、中斷、資料變動及重複請求不誤寫。
- [x] 2.2 驗收保留歷史、依案號讀回、解除原案防重及其他案件仍正常查重，全程不重送刪除。

以上以虛構資料及暫存 SQLite 驗證。正式站人工驗收見 [acceptance.md](acceptance.md#補記平台手動刪除)，尚待本人操作。

本輪離線驗證採用 Node 24，完整測試 180 項通過、3 項 Linux 專用測試略過。另以虛構平台回覆、暫存 SQLite 和互動終端驗證本人否認及核准案號不符均維持未送審，確認且核准同一案號才補記已刪除。

## 3. 第一階段工具選擇

- [x] 3.1 明確定義刪除或撤案 Skill 的原案定位情境及選後意圖。更新原案定位工具描述。

## 4. 第二階段原案選擇

- [x] 4.1 定義候選摘要及揭露範圍。
- [x] 4.2 提供多筆摘要並等本人選擇，同步工具描述。
- [x] 4.3 選後重新定位，驗證執行資格、揭露及授權。
- [ ] 4.4 完成 S4 註銷選案人工驗收。

## 5. 整案移除資格一致性

- [x] 5.1 共用案號、進度與全案比對，驗證未提供、明細一致、矛盾、解析失敗及操作鎖定。
- [ ] 5.2 S4 實站核對本人核實原案刪除及撤案人工停點與回執。

離線驗證見 tests/managed-eligibility.spec.ts、tests/cancel-change.spec.ts 與 tests/removal-summary.spec.ts。完整測試 204 通過、3 略過。正式站結果另記於 add-cancel/browser-checklist.md。
