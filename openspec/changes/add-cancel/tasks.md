# 撤案與註銷工作清單

## 1. 實作與驗收

- [ ] 1.1 準備撤案與註銷。以替身驗證依原案狀態選路、以至少一項必要條件查詢、候選不唯一或狀態改變時停止、取消確認及斷線後先核對。由本人走查兩條路徑的實站停點。
  規格依據：[cancel](specs/cancel/spec.md)、[case-query](../add-case-query/specs/case-query/spec.md)
  前置工作：[case-query 1.1](../add-case-query/tasks.md)、[local-interfaces 1.2](../add-local-interfaces/tasks.md)。預估範圍：src/workflows/cancel.ts、src/browser/cancel.ts、src/mcp/tools/cancel.ts、skills/cancel/SKILL.md、tests/cancel.spec.ts。

  - 撤案走查確認「審核中」篩選、全案與所有受影響時段，以及最後「確定」由本人操作。
  - 註銷走查確認原案已核准、註銷查詢選「未送審」並由「新增」進入作業。流程停在單筆「註銷」和「整批註銷」按鈕之前，核對結果時只更新平台確認已註銷的時段。

雲端已用替身驗證撤案涵蓋全案、註銷保留原案核准狀態與選取範圍，以及不唯一、狀態改變或結果不明時停止。正式頁面定位及核實後更新的整合仍待驗。
