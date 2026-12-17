# 開發與交付腳本

預留給 Setup、Doctor 與套件封裝腳本。相關實作與驗收由平台封裝變更追蹤。

- [平台封裝工作清單](../openspec/changes/add-platform-packaging/tasks.md)
- [現有 npm 指令](../package.json)

- [封裝前檢查](package-preflight.mjs)。建置後執行 `node scripts/package-preflight.mjs <新目錄>` 可產生離線驗證用內容。封裝清單明列四個 SKILL.md 與兩份參考文件，保留 skills/ 下的相對路徑。新增資源時同步更新清單及封裝測試。
- [OpenAI Register 封裝](package-openai.mjs)。建置後使用 `--offline <新市集目錄> <新虛構資料絕對路徑>` 產生桌面離線套件。啟動前在外層 `plugins/bbgu-register-offline` 安裝鎖定的執行期依賴。正式站候選包省略 `--offline`，未驗證的標準業務入口回傳 `host_unverified`。
- 同一腳本的 `--verified-macos-register <新套件目錄>` 封裝已驗收的 macOS Codex 本機 Ask for approval 配置，固定建置時所用的 Node 絕對路徑。須安裝執行期依賴，並由本人在已驗收配置使用安裝後的套件。標記文件記錄這項部署決定，宿主的有效權限依 [隔離驗收](../openspec/changes/add-local-interfaces/tasks.md#macos-codex-020-桌面實測) 核實。啟動回執之後的遮蔽停止原因保存在本機 SQLite 的 `register_launch_stops`，以本機識別碼核對。
- 使用 `--verified-macos-register-marketplace <新市集目錄>` 產生 BBGU 本機市集及套件。在 `plugins/bbgu` 安裝鎖定的執行期依賴。封裝隨附 [macOS 安裝與驗收說明](../platforms/openai/INSTALL-macOS.md)。
- 開發時執行 `npm run update:codex`，從原始碼建置後更新已登錄的 BBGU 本機市集，並透過 Codex CLI 刷新同一個 Plugin。可沿用現有市集目錄和版本號。ZIP 與 npm 封裝留待發佈時製作。
- [桌面診斷封裝](package-preflight.mjs)。建置後以 `node dist/cli/diagnostic-write.js --init <全新虛構資料目錄>` 建立測試資料，資料目錄須使用絕對路徑。執行 `node scripts/package-preflight.mjs --desktop-diagnostics <新套件目錄> <虛構資料目錄>`，再於套件內的 `payload` 安裝鎖定的執行期依賴。桌面隔離驗收使用一般工具無法寫入的安裝副本與資料目錄，並沿用 `bbgu-safe-output-probe` 的 Plugin 名稱。
- [共用工作階段權限檢查](check-shared-access.mjs) 在 macOS 一般工具的預設權限下彙整安裝、依賴及上層目錄的 W_OK 結果。不得提權或據此自動啟用共用。
- [隔離目錄測試](check-shared-isolation.mjs) 僅在 macOS 產生獨立虛構檔案。prepare 及 cleanup 在本人權限執行，check 僅能用一般宿主權限。詳見[平台紀錄](../openspec/changes/add-shared-browser-session/platform-4.2.md)。
- [專案共用管理](session.mjs) 提供 npm run session:status、session:enable、session:disable。僅管理 Codex 已安裝副本，不得將有效授權寫入市集。更新及啟用共用[核對邏輯](session-policy.mjs)與[4.2 驗收摘要](session-42.json)。重新驗收後才可更新摘要，不能從未驗收的安裝自動登錄。
- [已驗收的 Node](reviewed-node.mjs) 供 `npm run session:status`、`session:enable`、`session:disable`、`update:codex` 及 `npm run bbgu -- <CLI 參數>` 使用。從 Node 24 或 26 啟動時，先核對固定的 NVM Node 24.22.1 路徑、權限及 SHA-256，只在本次程序內調整 PATH。執行檔缺失或不符時停止，勿自動採信其他 Node。升級時需同步核對 4.2 驗收紀錄。
- 專案內執行 `npm run bbgu -- session-status` 可讀取已安裝副本的 CLI 狀態。此入口先驗證安裝與環境，停用時預期為 `single_connection`。其他 CLI 參數會交由實際安裝的 BBGU 執行。
