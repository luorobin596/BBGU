# 本機 CLI 與 MCP 介面工作清單

## 1. 實作與驗收

- [ ] 1.1 驗證資料與 Profile 存取邊界（原任務 5）。以虛構資料證明具名查詢與受控寫入可用，Agent 無法直接讀寫 SQLite、存取 Profile 或控制專用 Chrome。 驗證：記錄實際客戶端、執行模式、OS 與權限配置，通過後才啟用正式站。
  規格依據：[local-records](../add-local-records/specs/local-records/spec.md)、[portal-browser](../add-portal-browser/specs/portal-browser/spec.md)、[local-interfaces](specs/local-interfaces/spec.md)
  前置工作：[portal-browser 1.2](../add-portal-browser/tasks.md)、[local-records 1.1](../add-local-records/tasks.md)。預估範圍：tests/permissions.spec.ts、scripts/check-access.ts。

- [ ] 1.2 公開受控的 Register MCP 工具（原任務 12）。驗證 Schema 並與 CLI 共用 Workflow；stdout 合規、預覽視窗留存、錯誤遮蔽。 驗證：stdio 整合測試與敏感字串檢查。
  規格依據：[local-interfaces](specs/local-interfaces/spec.md)、[portal-browser](../add-portal-browser/specs/portal-browser/spec.md)、[register](../add-register/specs/register/spec.md)
  前置工作：[register 1.5](../add-register/tasks.md)。預估範圍：src/mcp/server.ts、src/mcp/tools/register.ts、tests/mcp-register.spec.ts。

- [ ] 1.3 提供具名設定查詢與寫入工具（原任務 13）。查詢及更新限已確認機構或班別，驗證欄位白名單。 驗證：測錯誤輸入與授權寫入；別名重查可讀回。
  規格依據：[local-records](../add-local-records/specs/local-records/spec.md)、[local-interfaces](specs/local-interfaces/spec.md)
  前置工作：[local-interfaces 1.1](tasks.md)、[local-records 1.2](../add-local-records/tasks.md)、[local-interfaces 1.2](tasks.md)。預估範圍：src/mcp/tools/settings.ts、src/mcp/server.ts、tests/settings.spec.ts。

- [ ] 1.4 補齊共用入口註冊（原任務 19）。四個 workflow 可由 CLI 與 MCP 到達，所有不可逆操作由本人完成。 驗證：列舉工具並比較兩入口合法與非法輸入結果。
  規格依據：[local-interfaces](specs/local-interfaces/spec.md)
  前置工作：[case-query 1.2](../add-case-query/tasks.md)、[cancel 1.1](../add-cancel/tasks.md)、[change 1.1](../add-change/tasks.md)。預估範圍：src/cli/index.ts、src/mcp/server.ts、tests/interface-parity.spec.ts。
