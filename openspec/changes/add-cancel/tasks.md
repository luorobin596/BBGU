# 刪除與申請撤案工作清單

## 1. 實作與驗收

- [ ] 1.1 已核准案件禁止變更、撤銷、註銷或刪除。未送審刪除整筆申請，審核中申請撤案。變更時間或地點均先核實原案已移除，再重新登錄，保留其餘班次。驗收本人登入、單選查詢、整案人工停點、取消及中斷恢復、同一工作階段連續操作。
  規格依據：[cancel](specs/cancel/spec.md)、[case-query](../add-case-query/specs/case-query/spec.md)
  前置工作：[case-query 1.1](../add-case-query/tasks.md)、[local-interfaces 1.2](../add-local-interfaces/tasks.md)。預估範圍：src/workflows/cancel.ts、src/browser/cancel.ts、src/mcp/tools/cancel.ts、skills/cancel/SKILL.md、tests/cancel.spec.ts。

2026-12-13 已依錄製接上共用 CLI、具名 MCP 與人工確認。離線測試涵蓋單選回查、核准鎖定、整案處理與重登。實站停點、結果證據、登入沿用與跨入口比對仍待[本人驗收](../add-cancel/acceptance.md)。

## 2. 平台手動刪除補記

- [ ] 2.1 接續 add-case-query 3.1，實作本人確認、獨立核准、原案核對及本機補記，驗證拒絕、中斷、資料變動及重複請求不誤寫。
- [ ] 2.2 驗收保留歷史、依案號讀回、解除原案防重及其他案件仍正常查重，全程不重送刪除。
