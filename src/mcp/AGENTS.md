# 本機 MCP 介面

本目錄包含離線診斷與登錄的 stdio MCP 入口。工具契約定義允許的輸入、輸出與資料存取邊界。

- [桌面直接 stdio 診斷入口](desktop-diagnostics.ts)
- [早期 stdio 轉接程序](diagnostics.ts)
- [早期 Unix socket 診斷服務](diagnostic-service.ts)
- [登錄工具的 stdio 入口](server.ts)
- [業務工具目錄](tools/AGENTS.md)
- [本機介面契約](../../openspec/changes/add-local-interfaces/specs/local-interfaces/spec.md)

## 離線試作

執行 `npm test -- tests/desktop-approval.spec.ts` 可驗證桌面診斷版的 stdio、MCP 表單核准、一次性 CLI 和 SQLite 讀回。桌面載入與檔案權限依 [OpenSpec 1.1](../../openspec/changes/add-local-interfaces/tasks.md) 另驗。封裝方式見[開發與交付腳本](../../scripts/AGENTS.md)。

早期 Unix socket 試作的測試與結果可從 Git `5b613b3` 及 [1.1 實測紀錄](../../openspec/changes/add-local-interfaces/tasks.md#11-實測紀錄) 查閱。

標準業務入口在未驗宿主回傳 `host_unverified`。執行 `npm test -- tests/mcp-register.spec.ts` 可透過 stdio SDK、虛構案件及替身頁面驗證登錄預覽。

- [查詢工作階段與業務交接](query-connection.ts)
