# 變更工作清單

## 1. 實作與驗收

- [ ] 1.1 準備變更與重申。以 Workflow 替身驗證原登錄案已核准與變更查詢「未送審」分開判讀、候選不唯一時停止、單筆及多筆核對後人工接手。審核中撤案重申時以五天改一天驗證保留四天。已核准換機構時驗證註銷已核實才準備新案。撤案或註銷結果不明時皆暫停準備新案。
  規格依據：[change](specs/change/spec.md)、[cancel](../add-cancel/specs/cancel/spec.md)、[register](../../specs/register/spec.md)
  前置工作：[register 1.5](../archive/2026-12-08-add-register/tasks.md)、[cancel 1.1](../add-cancel/tasks.md)。預估範圍：src/workflows/change.ts、src/browser/change.ts、src/mcp/tools/change.ts、skills/change/SKILL.md、tests/change.spec.ts。
  本人走查「變更」查詢、「新增」及單筆和多筆的人工停點，記錄實際頁面結果。兩入口一致性由[共用入口註冊任務](../add-local-interfaces/tasks.md)驗收。

雲端已用替身驗證已核准原案的變更停點、撤案重申保留其餘時段、換機構須先核實註銷，以及結果不明時暫停。正式頁面定位與入口註冊仍待驗。
