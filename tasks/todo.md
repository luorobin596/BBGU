# BBGU 工作清單

依[核准規格總覽](../openspec/README.md)與[實作計畫](../PLANS.md)拆解。各項的「規格依據」決定驗收條件，「前置工作」表示執行順序。以下命令是實作後的驗證目標。每項含預估檔案範圍，測試採假資料；正式站人工操作另記結果。

### 1. 建立 TypeScript 核心建置

規格依據：[規格總覽](../openspec/README.md)

- [x] 乾淨安裝後可編譯 strict TS、執行 Playwright Test。
- 驗證方式：npm ci、npm run build、npm test。
- 前置工作：無。預估範圍：package.json、package-lock.json、tsconfig.json、src/cli/index.ts、playwright.config.ts、tests/build.spec.ts。

### 2. 啟動專用可見 Chrome

規格依據：[portal-browser](../openspec/changes/add-portal-browser/specs/portal-browser/spec.md)

- [ ] CLI 能開空白專用視窗；重複開啟同一 Profile 受阻，關閉後可再啟動。
- 驗證方式：離線 session 測試及手動啟閉空白 Chrome。
- 前置工作：1。預估範圍：src/browser/session.ts、src/cli/index.ts、tests/session.spec.ts。

### 3. 本人錄製並審查首份 Register

規格依據：[portal-browser](../openspec/changes/add-portal-browser/specs/portal-browser/spec.md)、[register](../openspec/changes/add-register/specs/register/spec.md)

- [ ] 本人在登入後錄到單筆預覽，審查 locator、輸入值及網址，再提供去識別化副本。
- 驗證方式：本人核對副本含一個機構與時段的操作順序；開發者只接收主動交付的副本。
- 前置工作：無；可與 1–2 同時進行。預估範圍：專案外，由本人保管。

**檢查點 3**　核對本組驗證紀錄、已實作部分的建置與測試，以及仍須本人或實機驗證的項目。

### 4. 持久化送審歷程

規格依據：[local-records](../openspec/changes/add-local-records/specs/local-records/spec.md)

- [ ] 記錄預填、送審、待確認與實際時段；關閉重開可讀，重匯同案不重計。
- 驗證方式：暫存 SQLite 測試交易失敗、重試與重開。
- 前置工作：1。預估範圍：src/records/store.ts、src/records/schema.ts、tests/records.spec.ts。

### 5. 驗證資料與 Profile 存取邊界

規格依據：[local-records](../openspec/changes/add-local-records/specs/local-records/spec.md)、[portal-browser](../openspec/changes/add-portal-browser/specs/portal-browser/spec.md)、[local-interfaces](../openspec/changes/add-local-interfaces/specs/local-interfaces/spec.md)

- [ ] 以虛構資料證明具名 MCP 查詢與受控寫入可用，Agent 無法直接讀寫 SQLite、存取 Profile 或控制專用 Chrome。通過後才啟用該配置的正式站。
- 驗證方式：在目標桌面身分測試實際檔案權限，記錄版本與缺口。
- 前置工作：2、4。預估範圍：tests/permissions.spec.ts、scripts/check-access.ts。

### 6. 機構別名、班別與常用規則

規格依據：[local-records](../openspec/changes/add-local-records/specs/local-records/spec.md)

- [ ] 支援別名與明示更新；60 天五個不同日期或連續兩筆即持續保留；外部案件依送件順序計算。
- 驗證方式：固定時鐘測跨日邊界、同日多班、亂序匯入及單次改班。
- 情境驗收：以一案五天、同日兩班、連續兩筆含同一機構後改報其他機構、超過 60 天仍保留等資料驗收；兩筆案件共同包含的每一家機構都達到連續門檻。
- 前置工作：4。預估範圍：src/records/institutions.ts、tests/institutions.spec.ts。

**檢查點 6**　核對本組驗證紀錄、已實作部分的建置與測試，以及仍須本人或實機驗證的項目。

### 7. 查案及同步歷程

規格依據：[case-query](../openspec/changes/add-case-query/specs/case-query/spec.md)、[local-records](../openspec/changes/add-local-records/specs/local-records/spec.md)

- [ ] 核准快取、指定重查、待確認、分頁與平台外部案件均可正確處理；不確定結果可辨識。
- 驗證方式：替身測查案分支，另由本人核對實站查詢與分頁定位。
- 情境驗收：用一筆五日的手動送件查核一案五日、民國送審日換算、跨次同步去重。
- 前置工作：2、4。預估範圍：src/browser/query.ts、src/workflows/case-query.ts、tests/query.spec.ts。

### 8. 辨識重複與時段衝突

規格依據：[register](../openspec/changes/add-register/specs/register/spec.md)、[case-query](../openspec/changes/add-case-query/specs/case-query/spec.md)

- [ ] 同機構相同核准／審核中時段略過，部分重疊標待確認，其餘仍可準備。
- 驗證方式：五班含完全重複、部分重疊與無衝突；另測全部重複。
- 前置工作：7。預估範圍：src/workflows/check-shifts.ts、tests/check-shifts.spec.ts。

**檢查點 8**　核對本組驗證紀錄、已實作部分的建置與測試，以及仍須本人或實機驗證的項目。

### 9. 依審查稿準備單筆到預覽

規格依據：[portal-browser](../openspec/changes/add-portal-browser/specs/portal-browser/spec.md)、[register](../openspec/changes/add-register/specs/register/spec.md)

- [ ] 以代碼或地區加全名定位機構，參數化多日／多機構，驗證頁面後交還控制。
- 驗證方式：以替身測未知頁與逾時；本人以需要辦理的案件核對 locator 至預覽。
- 情境驗收：按登錄規格核對地區與類別篩選、搜尋字、完整名稱及代碼，並驗同一次加入第二家機構。
- 前置工作：2、3。預估範圍：src/browser/register.ts、tests/register-browser.spec.ts。

### 10. CLI 串接 Register

規格依據：[register](../openspec/changes/add-register/specs/register/spec.md)、[local-interfaces](../openspec/changes/add-local-interfaces/specs/local-interfaces/spec.md)

- [ ] CLI 驗證必填欄位、分組及預查；回傳 ready_for_review 時 Chrome 仍可人工編輯。
- 驗證方式：npm run test:integration；驗證跨機構同筆與獨立兩筆。
- 前置工作：6、8、9。預估範圍：src/cli/index.ts、src/workflows/register.ts、tests/register.spec.ts。

### 11. 核對人工送審與中斷恢復

規格依據：[register](../openspec/changes/add-register/specs/register/spec.md)、[case-query](../openspec/changes/add-case-query/specs/case-query/spec.md)、[local-records](../openspec/changes/add-local-records/specs/local-records/spec.md)

- [ ] 記錄實際送審值；關窗、逾時或同案併發均先核對，避免重送。
- 驗證方式：暫存庫重啟、雙入口競爭及修改單一時段案例。
- 情境驗收：以人工修改單次時段 驗證案件與常用早班分別保存。
- 前置工作：10。預估範圍：src/workflows/reconcile.ts、src/records/store.ts、tests/reconcile.spec.ts。

**檢查點 11**　核對本組驗證紀錄、已實作部分的建置與測試，以及仍須本人或實機驗證的項目。

### 12. 公開受控的 Register MCP 工具

規格依據：[local-interfaces](../openspec/changes/add-local-interfaces/specs/local-interfaces/spec.md)、[portal-browser](../openspec/changes/add-portal-browser/specs/portal-browser/spec.md)、[register](../openspec/changes/add-register/specs/register/spec.md)

- [ ] 驗證 Schema 並與 CLI 共用 Workflow；stdout 合規、預覽視窗留存、錯誤遮蔽。
- 驗證方式：stdio 整合測試與敏感字串檢查。
- 前置工作：11。預估範圍：src/mcp/server.ts、src/mcp/tools/register.ts、tests/mcp-register.spec.ts。

### 13. 提供設定查詢與寫入工具

規格依據：[local-records](../openspec/changes/add-local-records/specs/local-records/spec.md)、[local-interfaces](../openspec/changes/add-local-interfaces/specs/local-interfaces/spec.md)

- [ ] 具名查詢已確認機構或班別並限制欄位；本人明示時才受控更新設定。
- 驗證方式：測錯誤輸入與授權寫入；別名重查可讀回。
- 前置工作：5、6、12。預估範圍：src/mcp/tools/settings.ts、src/mcp/server.ts、tests/settings.spec.ts。

**檢查點 13**　核對本組驗證紀錄、已實作部分的建置與測試，以及仍須本人或實機驗證的項目。

### 14. 轉換 Register Skill

規格依據：[register](../openspec/changes/add-register/specs/register/spec.md)、[platform-packaging](../openspec/changes/add-platform-packaging/specs/platform-packaging/spec.md)

- [ ] 文字、圖片及授權日曆可辨識候選；資料不足或時段衝突須確認；Skill 調用業務工具。
- 驗證方式：虛構行程驗同日接續、獨立事件、未知機構與明示更改。
- 情境驗收：依登錄規格的情境表逐例驗收，包含非熱門機構、私人行程排除、未知縮寫、班別別名與沒有巡迴字樣的接續事件。
- 前置工作：12、13。預估範圍：skills/register/SKILL.md、evals/cases.md。

### 15. 第一個桌面客戶端驗收

規格依據：[platform-packaging](../openspec/changes/add-platform-packaging/specs/platform-packaging/spec.md)、[register](../openspec/changes/add-register/specs/register/spec.md)

- [ ] macOS ChatGPT Desktop 私下載入首份 Skill 和 MCP，可由日曆候選走到人工確認。
- 驗證方式：驗 manifest、工具列表與預覽交接，復查實際權限。
- 前置工作：14。預估範圍：platforms/openai/plugin.json、platforms/openai/mcp.json、scripts/package-openai.ts、tests/openai-package.spec.ts。

**檢查點 15**　核對本組驗證紀錄、已實作部分的建置與測試，以及仍須本人或實機驗證的項目。

### 16. 提供案件查詢入口

規格依據：[case-query](../openspec/changes/add-case-query/specs/case-query/spec.md)、[local-interfaces](../openspec/changes/add-local-interfaces/specs/local-interfaces/spec.md)

- [ ] 兩入口共用查案且可強制更新；每案只向 AI 回傳三欄。
- 驗證方式：測快取與平台來源、欄位白名單及錯誤摘要。
- 前置工作：7、12。預估範圍：src/mcp/tools/query.ts、src/cli/index.ts、skills/case-query/SKILL.md、tests/query-output.spec.ts。

### 17. 準備撤案與註銷

規格依據：[cancel](../openspec/changes/add-cancel/specs/cancel/spec.md)、[case-query](../openspec/changes/add-case-query/specs/case-query/spec.md)

- [ ] 依狀態選擇操作，列出影響日，最後一步人工處理；未知結果先核對。
- 驗證方式：測多候選、取消確認及斷線；本人核對實站停點。
- 前置工作：7、12。預估範圍：src/workflows/cancel.ts、src/browser/cancel.ts、src/mcp/tools/cancel.ts、skills/cancel/SKILL.md、tests/cancel.spec.ts。

### 18. 準備變更與重申

規格依據：[change](../openspec/changes/add-change/specs/change/spec.md)、[cancel](../openspec/changes/add-cancel/specs/cancel/spec.md)、[register](../openspec/changes/add-register/specs/register/spec.md)

- [ ] 已核准可準備變更；需撤案時本人確認完成後才重建，五天改一天保留其餘四天。
- 驗證方式：以 Workflow 替身測已撤回與未確認；兩入口的一致性於任務 19 驗收。
- 前置工作：11、17。預估範圍：src/workflows/change.ts、src/browser/change.ts、src/mcp/tools/change.ts、skills/change/SKILL.md、tests/change.spec.ts。

**檢查點 18**　核對本組驗證紀錄、已實作部分的建置與測試，以及仍須本人或實機驗證的項目。

### 19. 補齊共用入口註冊

規格依據：[local-interfaces](../openspec/changes/add-local-interfaces/specs/local-interfaces/spec.md)

- [ ] 四個 workflow 可由 CLI 與 MCP 到達，所有不可逆操作由本人完成。
- 驗證方式：列舉工具並比較兩入口合法與非法輸入結果。
- 前置工作：16、17、18。預估範圍：src/cli/index.ts、src/mcp/server.ts、tests/interface-parity.spec.ts。

### 20. Setup 與 Doctor

規格依據：[platform-packaging](../openspec/changes/add-platform-packaging/specs/platform-packaging/spec.md)

- [ ] 兩系統可檢查相依、Chrome、MCP 與目錄權限；再次初始化保留原資料。
- 驗證方式：乾淨環境與不同工作目錄執行 npm run setup、npm run doctor。
- 情境驗收：在缺正式執行相依的環境驗證 Setup 可補齊並重跑，Doctor 可明確診斷。
- 前置工作：2、5、12。預估範圍：scripts/setup.ts、scripts/doctor.ts、package.json、tests/setup.spec.ts。

**檢查點 20**　核對本組驗證紀錄、已實作部分的建置與測試，以及仍須本人或實機驗證的項目。

### 21. 雙套件私下打包

規格依據：[platform-packaging](../openspec/changes/add-platform-packaging/specs/platform-packaging/spec.md)

- [ ] 兩套件含同源四份 Skill 與 MCP、可定位資源；正式包排除開發錄製及敏感檔。
- 驗證方式：npm run package；驗 OpenAI Schema 與 agy plugin validate --strict。
- 情境驗收：另實測 Antigravity 本機與私有 GitHub 來源安裝，記錄各入口可用性。
- 前置工作：15、19、20。預估範圍：platforms/antigravity/plugin.json、platforms/antigravity/mcp_config.json、scripts/package.ts、package.json、tests/package.spec.ts。

### 22. 跨端交付驗收

規格依據：[platform-packaging](../openspec/changes/add-platform-packaging/specs/platform-packaging/spec.md)、[local-interfaces](../openspec/changes/add-local-interfaces/specs/local-interfaces/spec.md)

- [ ] 記錄四客戶端 × 兩系統的安裝、重啟、診斷、權限與日曆能力；僅實測通過者列可用。
- 驗證方式：逐組記版本及結果；驗升級後 SQLite、日誌遮蔽、無敏感除錯產物。
- 前置工作：21。預估範圍：tasks/acceptance.md、docs/installation.md。

**檢查點 22**　核對本組驗證紀錄、已實作部分的建置與測試，以及仍須本人或實機驗證的項目。
