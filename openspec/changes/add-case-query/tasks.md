# 案件查詢工作清單

## 1. 實作與驗收

- [ ] 1.1 查案及同步歷程。核准快取、指定重查、待確認、分頁與平台外部案件均可正確處理；不確定結果可辨識。 驗證：替身測查案分支，另由本人核對實站查詢與分頁定位。
  規格依據：[case-query](specs/case-query/spec.md)、[local-records](../add-local-records/specs/local-records/spec.md)
  情境驗收：用一筆五日的手動送件查核一案五日、民國送審日換算、跨次同步去重。
  另驗缺少案件編號和支援日期時先補資料、以日期與登錄類別查審核中及已核准、「未送審」分開查詢、平台拒絕或僅涵蓋部分日期、撤回案件可瀏覽，以及跨頁去重。人工走查記錄實際查詢欄位、日期限制、狀態及分頁結果。
  前置工作：[portal-browser 1.2](../add-portal-browser/tasks.md)、[local-records 1.1](../add-local-records/tasks.md)。預估範圍：src/browser/query.ts、src/workflows/case-query.ts、tests/query.spec.ts。

- [ ] 1.2 提供案件查詢入口。兩入口共用查案且可強制更新；每案只向 Agent 回傳本機案件識別碼、進度與送審日期。 驗證：測快取與平台來源、欄位白名單及錯誤摘要。
  規格依據：[case-query](specs/case-query/spec.md)、[local-interfaces](../add-local-interfaces/specs/local-interfaces/spec.md)
  前置工作：[case-query 1.1](tasks.md)、[local-interfaces 1.2](../add-local-interfaces/tasks.md)。預估範圍：src/mcp/tools/query.ts、src/cli/index.ts、skills/case-query/SKILL.md、tests/query-output.spec.ts。
