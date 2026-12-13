# 自動化測試

以 Playwright Test 驗證命令列、瀏覽器操作、業務流程及本機紀錄。執行入口為 `npm test`。

執行 `npm run test:integration` 可驗證 CLI 輸入、登錄防重、分組與中斷恢復，使用虛構案件、暫存 SQLite 與替身回應。

- [CLI 啟動、輸入與摘要](build.spec.ts)
- [專用 Chrome 工作階段](session.spec.ts)與[可讀暫存檔留存](session-retention.spec.ts)
- [平台導覽與狀態驗證](portal.spec.ts)與[登入入口重用離線驗證](portal-navigation.spec.ts)
- [登錄填表與預覽](register-browser.spec.ts)
- [登錄防重與時段衝突](check-shifts.spec.ts)
- [登錄分組與流程](register.spec.ts)
- [編譯後登錄 CLI 的人工交接](register-cli.spec.ts)與[本機 MCP 登錄](mcp-register.spec.ts)
- [撤案、註銷與變更規則](cancel-change.spec.ts)
- [封裝前檢查](package-preflight.spec.ts)
- [送審結果核對與恢復](reconcile.spec.ts)
- [案件查詢頁面與定位](query-browser.spec.ts)
- [查詢、同步與案件狀態](query.spec.ts)
- [SQLite 持久化與交易](records.spec.ts)
- [機構別名、班別與常用規則](institutions.spec.ts)
- [測試設定](../playwright.config.ts)

- [本機比對與接續查詢離線測試](query-session.spec.ts)
