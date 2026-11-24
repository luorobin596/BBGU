# BBGU 實作計畫

以[核准規格](openspec/README.md)為基準。第一個交付是使用者在可見 Chrome 登入後，由本機 CLI 呼叫共用 Register 準備單筆申請到預覽。第二個交付才從 macOS 的 ChatGPT Desktop 以自然語言完成同一流程。完整交付涵蓋四個私下安裝客戶端、兩個作業系統與四個 Skill。

需求、權限邊界與驗收條件以核准規格為準。若實作需要改動需求，先更新規格並取得核准，再同步本計畫與受影響的待辦。

## 工作順序

|階段|可展示的結果|工作項目|規格依據|
|---|---|---|---|
|核心起點|可建置並啟動專用 Chrome；使用者可同時自行錄製|1–3|[規格總覽](openspec/README.md)、[portal-browser](openspec/changes/add-portal-browser/specs/portal-browser/spec.md)、[register](openspec/changes/add-register/specs/register/spec.md)|
|本機資料與查案|可用虛構資料驗證設定、歷史、查案與防重複|4–8|[local-records](openspec/changes/add-local-records/specs/local-records/spec.md)、[portal-browser](openspec/changes/add-portal-browser/specs/portal-browser/spec.md)、[case-query](openspec/changes/add-case-query/specs/case-query/spec.md)、[register](openspec/changes/add-register/specs/register/spec.md)、[local-interfaces](openspec/changes/add-local-interfaces/specs/local-interfaces/spec.md)|
|第一個 CLI 流程|以已審查的定位方式填至預覽；人工編輯與中斷可核對|9–11|[portal-browser](openspec/changes/add-portal-browser/specs/portal-browser/spec.md)、[register](openspec/changes/add-register/specs/register/spec.md)、[case-query](openspec/changes/add-case-query/specs/case-query/spec.md)、[local-records](openspec/changes/add-local-records/specs/local-records/spec.md)、[local-interfaces](openspec/changes/add-local-interfaces/specs/local-interfaces/spec.md)|
|桌面端 Register|受控 MCP 與 CLI 共用流程，首個桌面端可操作|12–15|[local-interfaces](openspec/changes/add-local-interfaces/specs/local-interfaces/spec.md)、[register](openspec/changes/add-register/specs/register/spec.md)、[platform-packaging](openspec/changes/add-platform-packaging/specs/platform-packaging/spec.md)、[local-records](openspec/changes/add-local-records/specs/local-records/spec.md)|
|其他業務|可查詢、撤案、註銷及變更|16–18|[case-query](openspec/changes/add-case-query/specs/case-query/spec.md)、[cancel](openspec/changes/add-cancel/specs/cancel/spec.md)、[change](openspec/changes/add-change/specs/change/spec.md)、[local-interfaces](openspec/changes/add-local-interfaces/specs/local-interfaces/spec.md)|
|私下發佈|Setup、Doctor 與兩種安裝包通過各端驗收|19–22|[platform-packaging](openspec/changes/add-platform-packaging/specs/platform-packaging/spec.md)、[local-interfaces](openspec/changes/add-local-interfaces/specs/local-interfaces/spec.md)|

完整依賴、驗收及檢查點見 [工作清單](tasks/todo.md)。資料庫與瀏覽器均由工作流程協調，MCP、CLI 和 Skill 共用同一條業務路徑。Google 日曆授權與讀取在 Agent 端進行。自動化測試使用暫存資料庫與瀏覽器動作替身；不建模擬網站。

## 首次驗收走查

先以假行程重現「常用機構與其他已知機構」、班別衝突、同日接續與首次辨識機構，再用暫存 SQLite 重現一案五天、防重與送審後單日改時。桌面整合沿用同一組預期結果，由本人驗到預覽；只在本人實際送審後核對最終值。分別對應任務 6–11、14–16。詳細輸入與判定以模組規格為準。

## 實作依據與風險

- 首個桌面包只載入已接通受控工具的 Register Skill。套件名稱與實際內容在私下安裝時核對。
- 規格與任務由 OpenSpec 管理，原始錄製檔由本人在專案外保管。
- 第一份實際登錄 locator 依賴本人交付審查副本。查案、送審後核對等未被首份錄製涵蓋的畫面，以本人核對的固定介面資訊驗證；資料不足的分支維持待驗。基礎建置與離線測試可以先行。
- 以虛構資料提早驗證桌面 MCP 啟動及宿主隔離。Agent 使用具名查詢與更新工具；只有實測隔離通過的配置才可啟用正式站。
- 人工送審後斷線可能造成重送。先保存待核對狀態，以平台實際結果恢復；無唯一對應時保留待確認。
- Windows 主機、客戶端版本、Google 日曆連接與私下安裝能力列為實機驗收條件。正式站人工測試使用本人實際要處理的案件。權限、定位或安裝途徑未驗證時，記錄具體缺口。
