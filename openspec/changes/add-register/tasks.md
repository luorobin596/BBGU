# 登錄工作清單

## 1. 實作與驗收

- [x] 1.1 本人錄製、審查並交付首份單筆登錄副本。以本人主動交付的去識別化副本做人工走查，下列兩項均通過才勾選。
  無前置工作，可與[核心建置及專用 Chrome 開發](../add-portal-browser/tasks.md#1-核心起點)並行。錄製和審查依[Codegen 交付規格](../add-portal-browser/specs/portal-browser/spec.md#requirement-codegen-交付)，業務停點依[登錄預覽情境](specs/register/spec.md#scenario-到達預覽)。

  - 覆蓋範圍從本人登入後開始，保留加入一個機構、以「持續」新增一筆完整起訖、核對列表、儲存並到達送審前預覽的操作順序與固定介面文字。附件欄位留白。
  - 本人已逐行審查表單值、定位文字、網址及參數與本機路徑。交付的副本已移除私人值、登入與送審動作，原始錄製由本人在專案外保管。

  2026-12-01 副本交付驗收通過。本人確認已核對列表中的機構與起訖，附件留白至預覽；原始錄製保存在專案外，交付前已逐行檢查副本。已收到去識別化副本，涵蓋新增機構、持續起訖、儲存與預覽入口。本人確認從首頁到登入方式選取、單筆申請到預覽的操作均為實錄。錄製稿中僅人工登入後辨識並點選「登錄」的交接段尚未驗證。

  驗收紀錄只填副本是否交付、兩項驗收結果與缺口。副本交付後由 1.3 驗證正式頁面的實際定位與預覽流程。

- [x] 1.2 辨識重複與時段衝突。同機構相同核准／審核中時段略過，部分重疊標待確認，其餘仍可準備。 驗證：五班含完全重複、部分重疊與無衝突；另測全部重複。
  規格依據：[register](specs/register/spec.md)、[case-query](../add-case-query/specs/case-query/spec.md)
  前置工作：[case-query 1.1](../add-case-query/tasks.md)。預估範圍：src/workflows/check-shifts.ts、tests/check-shifts.spec.ts。

  2026-12-01 離線通過同一組五班的核准與審核中重複、部分重疊、起訖相接、跨機構、非有效進度及全部重複不建立申請。本人同意先沿用單頁查詢及 SQLite 已核實時段。已測單頁筆數不足或未取得實際時段時保留待確認。正式查詢欄位及結果由本人依 1.4 核對。

- [x] 1.3 依審查稿準備「持續」單筆到預覽。以替身驗證機構核對、逐筆新增、列表不符、未知頁與逾時，再由本人以需要辦理的案件核對實際頁面至預覽。
  規格依據：[portal-browser](../add-portal-browser/specs/portal-browser/spec.md)、[register](specs/register/spec.md)
  情境驗收包括機構代碼與非醫事類別、無唯一結果時停止、週一與週三兩筆起訖逐筆核對且不涵蓋週二、儲存確認後直接繼續、同一申請加入第二家機構、附件留白到達預覽，以及區分預覽前提示與正式「送審」。
  前置工作：[portal-browser 1.2](../add-portal-browser/tasks.md)、[register 1.1](tasks.md)。預估範圍：src/browser/register.ts、tests/register-browser.spec.ts。

  2026-12-01 本人完成本機正式站驗收。人工登入後，CLI 完成單筆登錄填表、時段核對與儲存，自動進入送審前預覽並回報 `ready_for_review`。

  同筆申請加入第二家機構時，搜尋結果出現同名但代碼不同的候選。本人確認在第二筆輸入補上完整 `code` 後，流程成功選取目標機構。

- [ ] 1.4 CLI 串接 Register。以 `npm run test:integration` 驗證必填欄位、分組及預查，確認跨機構同筆、獨立兩筆及 `ready_for_review` 後人工可編輯。另驗「間斷」、「選擇」、無實際起訖的重複規則及無效時間均在網站填表前停止，附件請求不讀檔或上傳。
  規格依據：[register](specs/register/spec.md)、[local-interfaces](../add-local-interfaces/specs/local-interfaces/spec.md)
  前置工作：[local-records 1.2](../add-local-records/tasks.md)、[register 1.2](tasks.md)、[register 1.3](tasks.md)。預估範圍：src/cli/index.ts、src/workflows/register.ts、tests/register.spec.ts。

  2026-12-01 離線通過舊陣列及獨立分組輸入、本機班別補全及差異檢查、兩機構合為一筆、兩組分開準備，並驗證不支援模式、無效起訖與附件均在啟動瀏覽器前停止。待本人核對新 CLI 的單頁預查、逐筆「持續」、附件留白、跨機構同筆、獨立組別各自預覽及 `ready_for_review` 的人工編輯。

- [ ] 1.5 核對人工送審與中斷恢復。以替身驗證成功畫面、唯一已送審案件、僅到預覽及未知結果，並驗證暫存庫重啟、雙入口競爭與手改單一時段的結果。關窗、逾時或同案併發均先核對，避免重送。
  規格依據：[register](specs/register/spec.md)、[case-query](../add-case-query/specs/case-query/spec.md)、[local-records](../add-local-records/specs/local-records/spec.md)
  情境驗收：以人工修改單次時段 驗證案件與常用早班分別保存。
  前置工作：[register 1.4](tasks.md)。預估範圍：src/workflows/reconcile.ts、src/records/store.ts、tests/reconcile.spec.ts。

  2026-12-01 離線使用同組虛構案例與暫存 SQLite 驗證已核實收據、唯一本機可核實案件、僅預覽、關窗或逾時、重啟、雙連線同案競爭。手改單次起訖後，案件保存核實值，原早班設定照舊。正式送審與送審後畫面需由本人核對。成功畫面的定位及實際起訖來源待驗，單頁只有摘要時維持 `pending_verification`。

- [ ] 1.6 轉換 Register Skill。文字、圖片及授權日曆可辨識候選；資料不足或時段衝突須確認；Skill 調用業務工具。 驗證：虛構行程驗同日接續、獨立事件、未知機構與明示更改。
  規格依據：[register](specs/register/spec.md)、[platform-packaging](../add-platform-packaging/specs/platform-packaging/spec.md)
  情境驗收：依登錄規格的情境表逐例驗收，包含非熱門機構、私人行程排除、未知縮寫、班別別名與沒有巡迴字樣的接續事件。
  前置工作：[local-interfaces 1.2](../add-local-interfaces/tasks.md)、[local-interfaces 1.3](../add-local-interfaces/tasks.md)。預估範圍：skills/register/SKILL.md、evals/cases.md。

雲端以編譯後的 CLI 和替身頁面驗證跨機構同筆、兩組分開預覽、人工編輯、關窗後核對及重啟時防止重複預填。Register Skill 的文字、圖片與日曆判讀案例已列入情境評估，待宿主載入後執行。
