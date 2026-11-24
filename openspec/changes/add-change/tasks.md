# 變更工作清單

## 1. 實作與驗收

- [ ] 1.1 準備變更與重申。已核准可準備變更；需撤案時本人確認完成後才重建，五天改一天保留其餘四天。 驗證：以 Workflow 替身測已撤回與未確認；兩入口一致性由[共用入口註冊任務](../add-local-interfaces/tasks.md)驗收。
  規格依據：[change](specs/change/spec.md)、[cancel](../add-cancel/specs/cancel/spec.md)、[register](../add-register/specs/register/spec.md)
  前置工作：[register 1.5](../add-register/tasks.md)、[cancel 1.1](../add-cancel/tasks.md)。預估範圍：src/workflows/change.ts、src/browser/change.ts、src/mcp/tools/change.ts、skills/change/SKILL.md、tests/change.spec.ts。
