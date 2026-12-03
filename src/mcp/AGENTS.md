# 本機 MCP 介面

本目錄包含離線診斷與登錄的 stdio MCP 入口。工具契約定義允許的輸入、輸出與資料存取邊界。

- [唯讀權限的 stdio 轉接程序](diagnostics.ts)
- [虛構資料與人工核准服務](diagnostic-service.ts)
- [登錄工具的 stdio 入口](server.ts)
- [業務工具目錄](tools/AGENTS.md)
- [本機介面契約](../../openspec/changes/add-local-interfaces/specs/local-interfaces/spec.md)

## 離線試作

執行 `npm test -- tests/permissions.spec.ts` 驗證 stdio 轉接與獨立服務。手動試作時，在專用操作員終端啟動 `node dist/mcp/diagnostic-service.js <socket 絕對路徑> <虛構資料父目錄絕對路徑>`，再讓測試客戶端以 `node dist/mcp/diagnostics.js <socket 絕對路徑>` 啟動轉接程序。兩條命令執行前需先建置，socket 的父目錄應由服務操作者控制。

服務會在操作員終端顯示待核准的虛構班別變更。操作員核對後輸入 `approve <請求識別碼>`，同一連線再送出相同更新參數才會寫入。此入口用於虛構資料驗證，正式部署須先保護服務程式、資料及操作員入口，並以桌面實測驗證有效權限。

標準業務入口在未驗宿主回傳 `host_unverified`。執行 `npm test -- tests/mcp-register.spec.ts` 可透過 stdio SDK、虛構案件及替身頁面驗證登錄預覽。
