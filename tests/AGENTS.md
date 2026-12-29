# 自動化測試

以 Playwright Test 驗證命令列、瀏覽器操作、業務流程及本機紀錄。執行入口為 `npm test`。

執行 `npm run test:integration` 可驗證 CLI 輸入、登錄防重、分組與中斷恢復，使用虛構案件、暫存 SQLite 與替身回應。

- [平台手動刪除查無核對與本機補記](manual-deletion.spec.ts)
- [CLI 啟動、輸入與摘要](build.spec.ts)
- [專用 Chrome 工作階段](session.spec.ts)與[可讀暫存檔留存](session-retention.spec.ts)
- [平台導覽與狀態驗證](portal.spec.ts)與[登入入口重用離線驗證](portal-navigation.spec.ts)
- [登錄填表與預覽](register-browser.spec.ts)
- [登錄防重與時段衝突](check-shifts.spec.ts)
- [登錄分組與流程](register.spec.ts)
- [編譯後登錄 CLI 的人工交接](register-cli.spec.ts)與[本機 MCP 登錄](mcp-register.spec.ts)
- [撤案、註銷與變更規則](cancel-change.spec.ts)
- [封裝前檢查](package-preflight.spec.ts)涵蓋 Skill 檔頭、章節、參考連結與封裝內容
- [送審結果核對與恢復](reconcile.spec.ts)
- [案件查詢頁面與定位](query-browser.spec.ts)
- [查詢、同步與案件狀態](query.spec.ts)
- [SQLite 持久化與交易](records.spec.ts)
- [機構別名、班別與機構保存](institutions.spec.ts)
- [測試設定](../playwright.config.ts)

- [本機比對與接續查詢離線測試](query-session.spec.ts)
- [案號查詢範圍、結果與本機操作歷史](query-evidence.spec.ts)

[共用工作階段替身](shared-session.spec.ts) 與 [本機跨程序通訊](shared-ipc.spec.ts) 只用虛構資料，不開啟 Chrome。後者需要允許暫存目錄內的 Unix socket。
 [驗收模式](acceptance.spec.ts) 使用替身與暫存封裝檢查離線邊界及核准。
- [主程序復原](chrome-process.spec.ts) 透過事件與程序替身驗證退出及身分核對，不啟動瀏覽器。
- [4.2 核准及隔離邊界](acceptance-boundaries.spec.ts) 以虛構資料驗證拒絕、取消、逾時、公開金鑰、端點與封裝摘要。
- [MCP 查詢授權逾時](acceptance-timeout.spec.ts) 以記憶體傳輸與真實計時器驗證 55 秒逾時及延遲核准。Mac 上若本人正在離線驗收，可用 `HOME="$(mktemp -d /private/tmp/bbgu-home.XXXXXX)" npm test -- tests/acceptance-timeout.spec.ts tests/acceptance-boundaries.spec.ts tests/acceptance.spec.ts` 隔離測試所見的家目錄。
- [隔離目錄對照測試](host-isolation.spec.ts) 需允許在暫存目錄建立 Unix socket。僅測可寫對照與清理範圍，不能當成宿主權限證據。
- [正式路徑及 CLI 前置檢查](session-access.spec.ts) 僅在暫存封裝測試虛構共用授權及無權限拒絕，不操作真實安裝。
- [共用設定管理](session-management.spec.ts) 在暫存目錄驗證確認、互斥、同版保留、停用及環境改變，不呼叫真實市集更新或啟動 Chrome。
