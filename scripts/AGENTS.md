# 開發與交付腳本

預留給 Setup、Doctor 與套件封裝腳本。相關實作與驗收由平台封裝變更追蹤。

- [平台封裝工作清單](../openspec/changes/add-platform-packaging/tasks.md)
- [現有 npm 指令](../package.json)

- [封裝前檢查](package-preflight.mjs)。建置後執行 `node scripts/package-preflight.mjs <新目錄>` 可產生離線驗證用內容。
- [OpenAI Register 封裝](package-openai.mjs)。建置後使用 `--offline <新市集目錄> <新虛構資料絕對路徑>` 產生桌面離線套件。啟動前在外層 `plugins/bbgu-register-offline` 安裝鎖定的執行期依賴。正式站候選包省略 `--offline`，未驗證的標準業務入口回傳 `host_unverified`。
- [桌面診斷封裝](package-preflight.mjs)。建置後以 `node dist/cli/diagnostic-write.js --init <全新虛構資料目錄>` 建立測試資料，資料目錄須使用絕對路徑。執行 `node scripts/package-preflight.mjs --desktop-diagnostics <新套件目錄> <虛構資料目錄>`，再於套件內的 `payload` 安裝鎖定的執行期依賴。桌面隔離驗收使用一般工具無法寫入的安裝副本與資料目錄，並沿用 `bbgu-safe-output-probe` 的 Plugin 名稱。
