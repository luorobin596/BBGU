# 登錄工作清單

## 1. 實作與驗收

- [ ] 1.1 本人錄製並審查首份 Register（原任務 3）。本人在登入後錄到單筆預覽，審查 locator、輸入值及網址，再提供去識別化副本。 驗證：本人核對副本含一個機構與時段的操作順序；開發者只接收主動交付的副本。
  規格依據：[portal-browser](../add-portal-browser/specs/portal-browser/spec.md)、[register](specs/register/spec.md)
  前置工作：無；可與 1–2 同時進行。預估範圍：專案外，由本人保管。

- [ ] 1.2 辨識重複與時段衝突（原任務 8）。同機構相同核准／審核中時段略過，部分重疊標待確認，其餘仍可準備。 驗證：五班含完全重複、部分重疊與無衝突；另測全部重複。
  規格依據：[register](specs/register/spec.md)、[case-query](../add-case-query/specs/case-query/spec.md)
  前置工作：[case-query 1.1](../add-case-query/tasks.md)。預估範圍：src/workflows/check-shifts.ts、tests/check-shifts.spec.ts。

- [ ] 1.3 依審查稿準備單筆到預覽（原任務 9）。以代碼或地區加全名定位機構，參數化多日／多機構，驗證頁面後交還控制。 驗證：以替身測未知頁與逾時；本人以需要辦理的案件核對 locator 至預覽。
  規格依據：[portal-browser](../add-portal-browser/specs/portal-browser/spec.md)、[register](specs/register/spec.md)
  情境驗收：按登錄規格核對地區與類別篩選、搜尋字、完整名稱及代碼，並驗同一次加入第二家機構。
  前置工作：[portal-browser 1.2](../add-portal-browser/tasks.md)、[register 1.1](tasks.md)。預估範圍：src/browser/register.ts、tests/register-browser.spec.ts。

- [ ] 1.4 CLI 串接 Register（原任務 10）。CLI 驗證必填欄位、分組及預查；回傳 ready_for_review 時 Chrome 仍可人工編輯。 驗證：npm run test:integration；驗證跨機構同筆與獨立兩筆。
  規格依據：[register](specs/register/spec.md)、[local-interfaces](../add-local-interfaces/specs/local-interfaces/spec.md)
  前置工作：[local-records 1.2](../add-local-records/tasks.md)、[register 1.2](tasks.md)、[register 1.3](tasks.md)。預估範圍：src/cli/index.ts、src/workflows/register.ts、tests/register.spec.ts。

- [ ] 1.5 核對人工送審與中斷恢復（原任務 11）。記錄實際送審值；關窗、逾時或同案併發均先核對，避免重送。 驗證：暫存庫重啟、雙入口競爭及修改單一時段案例。
  規格依據：[register](specs/register/spec.md)、[case-query](../add-case-query/specs/case-query/spec.md)、[local-records](../add-local-records/specs/local-records/spec.md)
  情境驗收：以人工修改單次時段 驗證案件與常用早班分別保存。
  前置工作：[register 1.4](tasks.md)。預估範圍：src/workflows/reconcile.ts、src/records/store.ts、tests/reconcile.spec.ts。

- [ ] 1.6 轉換 Register Skill（原任務 14）。文字、圖片及授權日曆可辨識候選；資料不足或時段衝突須確認；Skill 調用業務工具。 驗證：虛構行程驗同日接續、獨立事件、未知機構與明示更改。
  規格依據：[register](specs/register/spec.md)、[platform-packaging](../add-platform-packaging/specs/platform-packaging/spec.md)
  情境驗收：依登錄規格的情境表逐例驗收，包含非熱門機構、私人行程排除、未知縮寫、班別別名與沒有巡迴字樣的接續事件。
  前置工作：[local-interfaces 1.2](../add-local-interfaces/tasks.md)、[local-interfaces 1.3](../add-local-interfaces/tasks.md)。預估範圍：skills/register/SKILL.md、evals/cases.md。
