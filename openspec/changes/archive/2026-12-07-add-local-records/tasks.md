# 本機紀錄與班別設定工作清單

## 1. 實作與驗收

- [x] 1.1 持久化送審歷程。記錄預填、送審、待確認與實際時段；關閉重開可讀，重匯同案不重計。 驗證：暫存 SQLite 測試交易失敗、重試與重開。
  規格依據：[local-records](specs/local-records/spec.md)
  前置工作：[portal-browser 1.1](../2026-12-07-add-portal-browser/tasks.md)。預估範圍：src/records/store.ts、src/records/schema.ts、tests/records.spec.ts。

  2026-12-01 以虛構資料驗證 SQLite 重開、預填與最終時段分存、狀態歷程、外部案件重匯、交易中途失敗回復與重試。

- [x] 1.2 機構別名、班別與常用規則。支援別名與明示更新；60 天五個不同日期或連續兩筆即持續保留；外部案件依送件順序計算。 驗證：固定時鐘測跨日邊界、同日多班、亂序匯入及單次改班。
  規格依據：[local-records](specs/local-records/spec.md)
  情境驗收：以一案五天、同日兩班、連續兩筆含同一機構後改報其他機構、超過 60 天仍保留等資料驗收；最近兩筆案件共有的機構立即列為常用。
  前置工作：[local-records 1.1](tasks.md)。預估範圍：src/records/institutions.ts、tests/institutions.spec.ts。

  2026-12-01 完成本機 SQLite 驗收。五個去重後的實際支援日須落在同一個連續 60 天區間，各日不得早於台灣時間當日回推 59 天；未來支援日可計入。連續門檻以已核實的實際送件順序比對最近兩筆登錄案，本機以替身資料驗證亂序匯入及機構交集。全套 `npm test` 共 25 項通過。
