# 自動化測試

以 Playwright Test 驗證命令列、瀏覽器操作、業務流程及本機紀錄。執行入口為 `npm test`。

- [CLI 啟動、輸入與摘要](build.spec.ts)
- [專用 Chrome 與 Profile](session.spec.ts)
- [平台導覽與狀態驗證](portal.spec.ts)
- [登錄填表與預覽](register-browser.spec.ts)
- [案件查詢頁面與定位](query-browser.spec.ts)
- [查詢、同步與案件狀態](query.spec.ts)
- [SQLite 持久化與交易](records.spec.ts)
- [機構別名、班別與常用規則](institutions.spec.ts)
- [測試設定](../playwright.config.ts)
