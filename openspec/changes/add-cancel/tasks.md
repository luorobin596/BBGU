# 撤案與註銷工作清單

## 1. 實作與驗收

- [ ] 1.1 準備撤案與註銷（原任務 17）。依狀態選擇操作，列出影響日，最後一步人工處理；未知結果先核對。 驗證：測多候選、取消確認及斷線；本人核對實站停點。
  規格依據：[cancel](specs/cancel/spec.md)、[case-query](../add-case-query/specs/case-query/spec.md)
  前置工作：[case-query 1.1](../add-case-query/tasks.md)、[local-interfaces 1.2](../add-local-interfaces/tasks.md)。預估範圍：src/workflows/cancel.ts、src/browser/cancel.ts、src/mcp/tools/cancel.ts、skills/cancel/SKILL.md、tests/cancel.spec.ts。
