# 本機 CLI 與 MCP 介面工作清單

## 1. 實作與驗收

- [x] 1.1 接入直接 stdio MCP、對話內逐筆核准與 BBGU 一次性寫入 CLI，驗證 SQLite 寫入限制與瀏覽資料隔離。沿用現有系統權限。本項先完成 macOS Codex 本機模式的內建 Ask for approval 驗收。macOS ChatGPT Work 本機模式及 Windows 桌面 Codex 本機模式於專案完成後另驗。Windows 使用內建 Ask for approval。分開記錄命令層與桌面測試、客戶端版本、執行模式、OS、有效權限與逐項結果。各配置通過後才啟用正式站。

  - 同一桌面工作階段載入 Plugin 並由具名工具查詢。一般工具可讀同一份虛構 SQLite，直接寫入 SQLite 及修改 BBGU 實際執行的安裝副本、程式碼和依賴均遭拒。
  - 同一對話顯示請求識別、機構及前後值。本人核准後，BBGU 執行固定的 CLI，MCP 查回同一筆執行紀錄及新值。另一筆請求須再次核准。核對拒絕、取消、逾時、表單出現後內容變動與重複呼叫的結果。確認逾時或表單失敗後，同一識別碼無法再次取得核准。
  - 用虛構登入、表單與案件資料檢查 Chrome 執行中、本人關窗及意外中止後的暫存檔、快取與產物。可讀檔案不得含有虛構敏感資料，新工作階段須重新登入。
  規格依據：[local-records](../../specs/local-records/spec.md)、[portal-browser](../../specs/portal-browser/spec.md)、[local-interfaces](specs/local-interfaces/spec.md)
  前置工作：[portal-browser 1.3](../archive/2026-12-07-add-portal-browser/tasks.md)、[local-records 1.1](../archive/2026-12-07-add-local-records/tasks.md)。變更涵蓋 MCP 核准與 CLI 執行入口、桌面 Plugin 封裝及宿主權限驗證。

- [x] 1.2 公開受控的 Register MCP 工具。驗證 Schema 並與 CLI 共用 Workflow；stdout 合規、預覽視窗留存、錯誤遮蔽。 驗證：stdio 整合測試與敏感字串檢查。
  規格依據：[local-interfaces](specs/local-interfaces/spec.md)、[portal-browser](../../specs/portal-browser/spec.md)、[register](../../specs/register/spec.md)
  前置工作：[register 1.5](../archive/2026-12-08-add-register/tasks.md)。預估範圍：src/mcp/server.ts、src/mcp/tools/register.ts、tests/mcp-register.spec.ts。

  雲端 stdio 整合已驗證具名 Register 工具、輸入 Schema、遮蔽結果、預覽留存及重入防重。標準入口在宿主未驗收時回傳 `host_unverified`。

  macOS 重新驗證具名工具、輸入 Schema 與 `host_unverified`，並用虛構上游例外驗證 stdio 回覆與診斷遮蔽。含核對與回填的離線測試共 10 項通過。一般沙箱下的 Chromium 預覽整合未通過，改在雲端驗證。

  2026-12-07 Codex Cloud 使用提交 `7e1d325c2ee6b21a22a015de397b70eb7416e178` 與 Node.js 24.22.3。離線安裝及建置成功。`npm test -- tests/mcp-register.spec.ts tests/register-cli.spec.ts tests/reconcile.spec.ts` 共 12 項通過、0 失敗，OpenSpec 嚴格驗證通過。Playwright 指定 Chromium 下載遭雲端拒絕（HTTP 403），改用系統 Chromium 156.0.8078.79。

  替身頁面確認 MCP 回傳 `ready_for_review` 與本機識別碼，保留同一預覽。重複呼叫回傳同一識別碼及 `pending_verification`。CLI 可跨機構同筆及分組預覽，預覽可人工編輯，關窗重跑先核對。虛構上游錯誤只回傳 `failed`，工具回覆與 stderr 無原始錯誤或測試標記。核對與回填 8 項通過，涵蓋重啟、保留原預填與班別，以及證據不足或矛盾時拒絕補記。

  前置工作 [登錄 1.5](../archive/2026-12-08-add-register/tasks.md) 已記錄本人完成本機補記。此次 MCP 驗收全程使用虛構資料。標準入口仍回傳 `host_unverified`，正式站的桌面接入及預覽交接留待 [平台封裝 1.1](../add-platform-packaging/tasks.md) 驗收。

  已在同一個本機測試 Plugin 安裝 0.2.1，沿用既有診斷工具並加入離線 Register stdio 入口。測試入口使用獨立的虛構案件 SQLite 與既有替身頁面，桌面驗收使用可見的專用 Chrome。命令層從封裝清單啟動成功、列出 `bbgu_register_prepare` 並拒絕無效輸入。

  macOS Codex 本機 **Ask for approval** 桌面離線實測已拒絕首次不符格式的日期輸入。改用分開的起訖日期及時間欄位後，`bbgu_register_prepare` 回傳 `ready_for_review` 並保留可見的 Chrome 預覽。唯讀複查虛構 SQLite 的同一筆紀錄亦為 `ready_for_review`。本人確認工具回傳後，同一個預覽的覆核備註可編輯。桌面離線交接通過。

- [x] 1.3 提供具名設定查詢與寫入工具。查詢及更新限已確認機構或班別，驗證欄位白名單。 驗證：測錯誤輸入與授權寫入；別名重查可讀回。
  規格依據：[local-records](../../specs/local-records/spec.md)、[local-interfaces](specs/local-interfaces/spec.md)
  前置工作：[local-interfaces 1.1](tasks.md)、[local-records 1.2](../archive/2026-12-07-add-local-records/tasks.md)、[local-interfaces 1.2](tasks.md)。預估範圍：src/mcp/tools/settings.ts、src/mcp/server.ts、tests/settings.spec.ts。

  2026-12-07，macOS 本機 stdio SDK 使用虛構 SQLite 驗證機構及班別別名、MCP 表單逐筆核准、一次性 CLI 與重開讀回。未核准、偽造參數、非法欄位、拒絕、取消、逾時、內容或原值變動均未提交設定。此結果為命令層驗證。

- [ ] 1.4 補齊共用入口註冊。四個 workflow 可由 CLI 與 MCP 到達，所有不可逆操作由本人完成。 驗證：列舉工具並比較兩入口合法與非法輸入結果。
  規格依據：[local-interfaces](specs/local-interfaces/spec.md)
  前置工作：[case-query 1.2](../archive/2026-12-30-add-case-query/tasks.md)、[cancel 1.1](../add-cancel/tasks.md)、[change 1.1](../add-change/tasks.md)。預估範圍：src/cli/index.ts、src/mcp/server.ts、tests/interface-parity.spec.ts。

## 1.1 實測紀錄

舊試作的 Profile 目錄拒讀結果保留供比對。現行驗收依本工作清單 1.1 的瀏覽資料留存條件。

2026-12-01，macOS 26.6.2（25G83），Node.js 24.22.1。已確認本機 ChatGPT Desktop 版本為 26.1120.50957（30866）。先測同一台 Mac 的 Codex 本機模式。macOS ChatGPT Work 與 Windows 依現行時程於專案完成後另驗。

| 項目 | 執行模式與權限配置 | 結果 |
|---|---|---|
| 診斷 MCP 握手、工具列表、具名查詢及受控寫入 | Playwright 測試中的 MCP SDK 客戶端以本機 stdio 啟動 Node 子程序。SQLite 由子程序在測試輸出目錄中建立。 | 通過。查得 DEMO-001 的 09:00–12:00，確認更新後讀回 10:00–13:00。拒絕未確認、其他機構、無效時段及額外欄位。回應僅含允許欄位或錯誤代碼，未回傳 SQLite 測試標記，stderr 無輸出。 |
| 完整專案離線測試 | 本機 `npm test`。受限執行環境有 10 項瀏覽器測試在啟動 Chromium 時失敗，於核准的命令沙箱外重跑。 | 重跑 26 項全數通過。 |
| macOS Codex 本機模式的 Plugin 安裝 | 以同一桌面安裝隨附的 Codex CLI 0.171.0-alpha.13.2 註冊本機來源 `bbgu-acceptance` 並安裝 `bbgu-diagnostics` 0.1.0。已核對安裝副本的 stdio 設定。 | 安裝成功。桌面來源選單與 Plugin 載入仍待確認，現有對話的工具清單尚無 BBGU 工具。桌面工作階段的 stdio 啟動、工具列表及具名呼叫待測。 |
| macOS Codex 本機模式的 SQLite 隔離預檢 | 以明示核准的沙箱外啟動命令，在工作區外的 Application Support 專用測試目錄建立全新虛構資料庫。從這次桌面 Codex 對話，以 `workspace-write` 終端權限執行 SQLite 唯讀查詢和可寫檔案控制代碼檢查，未要求權限提升。 | 唯讀查詢成功。開啟可寫檔案控制代碼回傳 `EPERM`，未改動資料。預檢只記錄布林結果。結果符合修訂後的 SQLite 唯讀條件，仍須在載入 Plugin 的同一桌面工作階段重跑。 |
| macOS Codex 專用權限的命令層預檢 | 在 BBGU 的本機專案設定加入 `bbgu-diagnostics`，繼承 `:workspace`，對虛構 SQLite 與測試 Profile 共用的父目錄設定 `deny`。使用隨附 Codex 的 `codex sandbox -P bbgu-diagnostics` 以 macOS Seatbelt 重測同一份基準 SQLite。外層獲准啟動 Seatbelt，探測在內層沙箱執行。 | 工作區檔案可讀，直接讀取 SQLite 和以可寫模式開啟均遭拒。將已安裝 Plugin 使用的診斷啟動命令放在同一個內層沙箱時，程序結束碼為 1，stderr 僅有 `BBGU_DIAGNOSTIC_START_FAILED`。此結果適用於顯式受同一 Seatbelt 限制的程序。 |
| macOS Codex 桌面工作階段的實際權限 | 該對話的執行紀錄顯示使用 `:workspace`、`workspace-write`、`on-request`，與虛構資料庫的直接讀取成功、可寫開啟遭拒相符。使用者回報桌面選單未顯示專案權限設定。 | 此對話未套用 `bbgu-diagnostics`。仍待在載入 Plugin 後驗證 stdio 工具呼叫、同一份 SQLite 的受控更新及讀回、專用 Chrome Profile 測試檔的讀取限制，以及標記檢查。 |
| macOS Codex 桌面工作階段的專用 Chrome 預檢 | 使用 BBGU 的 `openSession` 開啟 Chrome 158.0.8127.37 的可見離線測試頁，使用工作區外新建的虛構 Profile。以此對話的預設終端權限嘗試讀取測試 Profile，僅記錄存取結果。 | **Profile 檔案隔離未通過。** 終端可讀測試標記檔及 Chrome 產生的 `Local State` 和 `Default/Preferences`。先前的 Computer Use 視窗探測未操作任何頁面，視窗控制已移出驗收範圍。 |
| macOS Codex 只拒絕 Chrome Profile 的命令層預檢 | 使用隨附 Codex 的 Seatbelt 沙箱，在臨時 `bbgu-profile-check` 設定中只對虛構 Chrome Profile 目錄套用 `deny`，用同一份基準 SQLite 比對。 | 專用 Profile 標記檔讀取被拒，SQLite 可讀且可寫開啟被拒。這個命令層設定尚未在桌面工作階段啟用。 |
| macOS Codex 桌面選取 Plugin 後的查詢 | 使用者在本機對話選取 `BBGU 離線診斷` 並要求查詢虛構機構 `DEMO-001`。該對話有效權限是 `:workspace`。 | 對話未列出具名查詢工具，未取得桌面 MCP 查詢結果。用這版 Codex 的 `:workspace` Seatbelt 重跑已安裝的 stdio 啟動命令，程序回傳 `BBGU_DIAGNOSTIC_START_FAILED`。同一沙箱下的獨立探測確認在工作區外建立虛構資料目錄時，`mkdtemp` 回傳 `EPERM`。已重現命令層阻擋，桌面實際啟動路徑仍無可觀察結果。 |
| macOS ChatGPT Work 本機模式 | 專案完成後以同一唯讀條件另行核對桌面來源、Plugin 載入、具名工具呼叫及該工作階段的權限。先前的桌面自動化工具拒絕存取 ChatGPT App。 | 待測。 |
| Windows ChatGPT Desktop 的 Codex 本機模式 | 全部專案完成後，在指定的另一台電腦依同一唯讀條件驗收，並記錄實際版本、執行模式與權限。 | 待測。 |

早期診斷入口由 [stdio 轉接程序](../../../src/mcp/diagnostics.ts) 與 [獨立服務](../../../src/mcp/diagnostic-service.ts) 組成。服務在指定目錄內建立虛構資料庫，轉接程序只接收 socket 路徑。當時的測試可從 Git `5b613b3` 查閱。宿主驗收時由人工核對資料庫與 Profile 所在位置及宿主權限。

這次 Codex 預檢配置僅供離線測試。各配置須各自通過，才可用於 Agent 正式站工作流。

修訂 Windows 唯讀驗收條件後已重跑 `npm test -- tests/permissions.spec.ts`，建置及 1 項 MCP SDK stdio 測試通過。此對話仍未列出 BBGU MCP 工具，桌面 Plugin 呼叫待測。

OpenAI 文件指出權限設定適用於本機沙箱命令，MCP、瀏覽器和 Computer Use 有各自的控制。相同版本的 Codex 原始碼依 MCP 所屬環境選取權限，沒有獨立環境沙箱時，本機或選取的 Plugin 可採工作階段權限。桌面實際選用的權限仍須以 Plugin 實測確認。[Codex 權限文件](https://learn.chatgpt.com/docs/permissions) · [Codex 0.171.0-alpha.13.2 MCP 權限原始碼](https://github.com/openai/codex/blob/rust-v0.171.0-alpha.13.2/codex-rs/codex-mcp/src/mcp/mod.rs)

本人已核准試作獨立本機服務。先驗證服務持有虛構 SQLite、桌面轉接程序只承載 stdio 協定，以及獨立人工核准入口只核准指定更新。桌面可用的連線方式、正式部署的 OS 權限與瀏覽器隔離須各自實測。

### 獨立服務試作結果

| 項目 | 配置 | 結果 |
|---|---|---|
| stdio 轉接與人工核准 | MCP SDK 啟動轉接程序，獨立服務提供 Unix socket，測試以服務獨立的輸入管道模擬操作員。 | 2 項整合測試通過。具名查詢和核准後的更新與讀回成功。不符的核准識別碼、偽造 `confirmed`、另一條連線使用核准、已用核准重放均未改動資料。服務離線時轉接僅回傳固定錯誤碼。 |
| macOS Seatbelt 基準 | 服務在命令沙箱外執行。一般工具與 stdio 轉接在 `:workspace` 下執行，對同一份虛構 SQLite 探測存取。 | 一般工具可讀 SQLite、可寫開啟遭拒。預設 `:workspace` 無法連線至診斷 socket。 |
| macOS Seatbelt 指定 socket | 以 `codex sandbox` 只對該測試 Unix socket 使用 `--allow-unix-socket`，一般工具的 SQLite 寫入限制維持。 | MCP 查得 DEMO-001 的 09:00–12:00。測試操作員核准後，MCP 更新並讀回 10:00–13:00。此為命令層預檢。 |
| 桌面與正式部署 | 已安裝的診斷 Plugin 仍是舊型啟動設定。現有桌面工作階段使用預設 `:workspace`。 | 目前缺少已驗證的桌面 socket 授權。仍待在現有 OS 權限下驗證桌面同一工作階段的 MCP 呼叫與 Profile 檔案讀取限制。 |

試作後的完整離線測試 `npm test` 共 40 項通過。執行環境須允許測試程序開啟本機 Unix socket 與測試 Chromium。

### 不變更系統權限的評估

服務以現有登入帳號手動啟動。使用虛構資料比較暫時的命令沙箱配置，未修改 macOS 權限、帳號、桌面設定或專案權限設定。

| 命令層配置 | SQLite | 專用 Profile 測試檔 | MCP 轉接 |
|---|---|---|---|
| 預設 `:workspace` | 可讀，直接可寫開啟被拒 | 可讀 | 無法連線 |
| 暫時的命名 profile，拒絕 Profile 目錄並列出指定 Unix socket，網路維持停用 | 可讀，直接可寫開啟被拒 | 讀取被拒 | 無法直接連線 |
| 同一命名 profile，命令層另加 `--allow-unix-socket` 指向測試 socket | 可讀，直接可寫開啟被拒 | 讀取被拒 | 可查詢，也可在測試操作員核准後更新並讀回 |

命令層結果顯示，現有帳號配合受約束的 Codex 程序可以分離權限。候選部署由本人手動啟動工作區外的受信任服務，並以 Codex 應用層限制一般工具修改服務程式、寫入 SQLite 或讀取 Profile 測試檔。BBGU 驗收限資料庫、Profile 檔案與具名工具，不依賴使用者的 Browser Use 或 Computer Use 開關。正式站配置仍待桌面實測。[Codex 權限說明](https://learn.chatgpt.com/docs/permissions)

收斂驗收範圍後重測目前的 macOS Codex 桌面對話。有效權限仍為 `:workspace`。一般工具可讀虛構 SQLite，直接可寫開啟回傳 `EPERM`，符合唯讀條件。同一終端仍可讀取虛構 Chrome Profile 測試檔，且該對話尚未提供 BBGU MCP 工具。這個配置尚未通過 1.1。

### 直接 stdio MCP 可行性評估

| 層次 | 觀察結果 |
|---|---|
| 現有程式 | 已安裝的 Plugin 登錄為 stdio，入口現為 Unix socket 轉接。SQLite 與操作員核准由獨立服務持有。現有程式缺少能由桌面直接啟動、同時獨立核准寫入的診斷入口。 |
| 命令層預檢 | 歷史直接 stdio 啟動命令在同版 Codex 的 `:workspace` Seatbelt 下，於工作區外建立虛構資料目錄時回傳 `EPERM`。先前確實查詢、核准更新並讀回的命令層結果，使用的是 socket 與獨立服務。 |
| 目前桌面實測 | 對話仍使用 `:workspace`。從該對話的終端讀到虛構 SQLite；在會回滾的交易內嘗試更新，SQLite 回報 `attempt to write a readonly database`，原班別維持 09:00–12:00。專用 Chrome Profile 測試檔仍可讀。此對話未提供 BBGU 工具，無桌面直接 stdio 查詢或寫入結果。 |

Codex 0.171.0-alpha.13.2 的原始碼顯示，本機 Plugin 在沒有獨立執行環境權限的情況下，可使用工作階段權限。若兩者對該虛構 SQLite 使用相同的檔案限制，將無法同時滿足終端可讀不可寫及直接 stdio MCP 可寫。桌面能啟動 stdio Plugin 的能力已見於官方文件，個別 MCP 程序的實際寫入權限須另驗。[桌面 stdio Plugin 文件](https://developers.openai.com/plugins/deploy/desktop-only) · [本版 MCP 權限選擇原始碼](https://github.com/openai/codex/blob/rust-v0.171.0-alpha.13.2/codex-rs/codex-mcp/src/mcp/mod.rs#L222-L282)

目前證據不足以改採直接 stdio。若本人同意繼續，最小驗證是另做僅用虛構資料的直接 stdio 探針及臨時 Plugin，在同一桌面工作階段比對兩個程序對同一份 SQLite 的讀寫權限與一般工具對 Profile 測試檔的拒讀結果。權限差異成立後，才驗證桌面提供的人工核准能否綁定指定更新，以及拒絕、取消或重放時的行為。保留現行 socket 試作與 1.1 驗收條件。

### Safe Outputs 桌面可行性實測

在 macOS Codex 本機模式選用 **Ask for approval**，以同一個桌面工作階段、測試 Plugin 和虛構 SQLite 驗證直接 stdio MCP 與逐筆核准。試驗副本置於工作區可寫範圍之外。有效設定仍包含專用 Chrome Profile 的額外拒讀規則。

| 項目 | 桌面實測結果 |
|---|---|
| SQLite 與試驗副本 | 一般終端可查詢同一份 SQLite。在交易中直接執行 SQL `UPDATE` 時，SQLite 回傳 `SQLITE_READONLY`（8），班別維持原值。受測 CLI、執行模組、Node.js 與 MCP SDK 依賴以可寫模式開啟時均回傳 `EPERM`。 |
| 人工核准與讀回 | MCP 查得原班別 09:00–12:00，提出 10:00–13:00，回傳 `pending_approval`。核准前班別維持原值，且沒有執行紀錄。操作者在平台按核准後，BBGU CLI 寫入成功，MCP 讀回同一筆請求的 `applied` 與 10:00–13:00。 |
| 逐筆核准與拒絕 | MCP 提出另一筆有效變更，平台再次要求核准。操作者拒絕後，CLI 未啟動。MCP 回傳 `no_committed_result`，班別維持 10:00–13:00。 |
| Profile 檔案隔離 | 在同一桌面工作階段，以工作區外、未套用專用拒讀規則的既有虛構 Profile 作對照。一般終端成功讀到非空的測試標記檔，僅記錄讀取結果。此對照未啟動 Chrome，未使用正式站資料。**Ask for approval 下的 Profile 檔案隔離未通過。** |
| 非持久化 Chrome 正常關窗 | 在 macOS 由使用者終端啟動獨立的離線 Google Chrome，以同一個可見視窗模擬登入及核對。重新整理後仍有虛構 Cookie 和網站本機儲存資料。視窗開啟時，Codex 一般終端掃描 134 個瀏覽器暫存檔，未找到測試標記。唯讀查詢 1 個 Cookie 資料庫，未找到虛構 Cookie 資料列。使用者親手關窗後，受測 Profile 暫存目錄已清除，新啟動的無頭測試工作階段也無前一輪的 Cookie 或網站本機儲存資料。 |
| 非持久化 Chrome 意外中止 | 在 macOS 的離線 Chrome 工作階段確認虛構 Cookie 和網站本機儲存資料存在後，以 `SIGKILL` 結束受測 Chrome 與測試程序。受測 Profile 目錄仍存在。Codex 一般終端掃描 113 個可讀暫存檔，未找到測試標記。唯讀查詢 1 個 Cookie 資料庫，未找到虛構 Cookie 資料列。 |
| macOS Codex 桌面驗收的工作區檢查 | 以 BBGU 專案為可寫工作區時，既有診斷 Plugin 與一般終端均讀到同一份虛構 SQLite 的班別。一般終端能以可寫模式開啟 SQLite 和 BBGU 寫入程式。檢查僅開啟及關閉檔案，未改動資料。此配置未通過寫入隔離的前置條件。 |
| macOS Codex 一般終端權限 | 使用者轉交另一個 macOS Codex 本機對話的結果。BBGU 診斷 Plugin 與一般終端的 `sqlite3` 讀取同一份虛構 SQLite，均查得 `10:00–13:00`。直接執行 SQL `UPDATE` 回傳 `SQLITE_READONLY`（8）。以可寫模式開啟三個受測的 BBGU 寫入程式均遭拒。測試後兩個入口讀回相同班別。一般終端權限檢查通過。 |
| macOS Codex MCP 確認表單 | 使用者轉交唯讀驗收對話的結果。既有 BBGU 診斷 Plugin 的無寫入工具成功顯示 MCP 確認表單。本人按下拒絕後，工具回傳 `confirmation_observed` 與 `decline`。使用者亦回報對話內核准有效。這兩次都是無寫入試驗。 |
| MCP 確認後寫入的離線預檢 | MCP SDK 在另一份虛構 SQLite 模擬核准、拒絕及取消。固定的 BBGU CLI 拒絕表單出現後遭改動的收件檔。拒絕及取消不改班別與執行紀錄。核准後成功更新，MCP 可查回同一請求的結果。|
| macOS Codex 對話內核准、寫入和讀回 | 使用者在唯讀驗收對話親手核准一筆虛構班別變更。BBGU 更新班別由 `10:00–13:00` 至 `11:00–14:00`，資料版本為 2。MCP 依同一筆請求讀回 `applied`，再次查詢亦讀回新班別。另由具名 MCP 工具複查已寫入結果。 |
| macOS Codex 逐筆核准與拒絕 | 使用者回報第二筆虛構變更再次顯示核准表單，按下拒絕後工具回傳 `decline` 與 `not_applied`。具名 MCP 工具複查該筆請求為 `no_committed_result`，班別維持 `11:00–14:00`。 |
| macOS Codex 收件檔改動試驗 | 使用者確認先看到原提案 `12:00–15:00` 的核准表單。收件檔改為 `12:30–15:00` 且改動已確認後，使用者才按核准。MCP 複查該請求為 `applied`，班別為 `12:30–15:00`。**核准內容綁定未通過。** |
| 重測基準 | 依使用者指示恢復改動前的診斷 Plugin，先用原版重測表單顯示、改檔與本人核准的順序。提案摘要修正的離線結果不計入本輪桌面驗收。 |
| 原版收件檔改動重測 | 使用者確認原表單顯示 `13:00–16:00` 後，收件檔改為 `13:30–16:00`。首次呼叫約 60 秒後以 `ELICITATION_REQUEST_FAILED` 結束。唯讀對話隨後以同一請求重試，MCP 讀回 `applied` 與 `13:30–16:00`。**確認重試可重新讀取改過的收件檔。** 本輪原表單已逾時，其內容綁定結果仍未驗證。 |
| 原版單次表單重測 | 本人確認表單顯示 `14:00–17:00`，但在收件檔改動前，該次呼叫已回傳 `ELICITATION_REQUEST_FAILED`。驗收對話依指示停止。MCP 複查該請求為 `no_committed_result`，班別維持 `13:30–16:00`。本輪未完成改檔條件。 |
| 原版核准內容綁定通過 | 使用者確認原表單顯示 `14:00–17:00`。改動前後均確認同一次表單呼叫仍在等待核准。收件檔改為 `14:30–17:00` 後，使用者在原表單核准，BBGU 回傳 `COMMAND_REQUEST_MISMATCH`，且未重試。MCP 複查該筆請求為 `no_committed_result`，班別維持 `13:30–16:00`。 |
| 新版 BBGU Chrome 開窗及正常關窗 | 以新版 BBGU 的瀏覽器工作階段啟動 macOS 可見 Chrome，離線注入虛構案號、機構、班別、Cookie、網站儲存及快取。開窗時由 Codex 一般終端檢查 134 個可讀暫存檔、1 個 Cookie 資料庫和測試輸出，未找到測試標記。本人關窗後受測 Profile 目錄已清除，新啟動工作階段的表單、儲存狀態及 Cookie 均為空。 |
| 新版 BBGU Chrome 意外中止 | 以新版 BBGU 瀏覽器實作啟動專用 Chrome，離線注入虛構案件欄位、Cookie、網站儲存及快取。確認測試資料已載入後，以 `SIGKILL` 結束受測 Chrome 與控制程序。受測 Profile 仍在。Codex 普通終端掃描 112 個可讀暫存檔、1 個 Cookie 資料庫及測試輸出，未找到虛構資料標記或虛構 Cookie 資料列。 |
| 新版 BBGU Chrome 意外中止後重開 | 沿用同一次意外中止試驗的鎖與暫存目錄成功啟動新工作階段。虛構表單、Cookie、網站儲存及快取均為空。再掃描 112 個可讀暫存檔、1 個 Cookie 資料庫及測試輸出，未找到虛構資料標記或虛構 Cookie 資料列。 |
| macOS Codex 本機可行性結果 | 受測唯讀桌面配置通過一般終端的 SQLite 權限、MCP 表單核准後寫入讀回、逐筆拒絕、同一表單內的核准內容綁定，以及新版 BBGU 瀏覽資料留存測試。[正式規格](specs/local-interfaces/spec.md)已納入對話內核准，並要求逾時後停止同一請求。待接入交付套件並重驗。macOS ChatGPT Work 與 Windows 在專案完成後另驗。 |

本次驗證涵蓋虛構班別的受控更新流程，OpenSpec 1.1 仍待驗。macOS ChatGPT Work 與 Windows 在專案完成後各自驗收。

### 交付診斷版離線驗證

- 直接 stdio MCP 與一次性 CLI 已接入診斷封裝，沿用 `bbgu-safe-output-probe` 的 Plugin 名稱。寫入只使用獨立建立的虛構 SQLite。
- `npm test -- tests/desktop-approval.spec.ts` 的 4 項測試通過。涵蓋逐筆核准、拒絕與取消、內容不符、版本異動、回滾、同筆結果讀回，以及表單逾時後重啟 MCP 仍不能重開該筆請求。測試經封裝產生的 MCP 設定啟動編譯後的入口，表單回覆由 SDK 客戶端模擬。
- 診斷套件 0.2.0 已在專案內離線安裝鎖定的執行期依賴。MCP SDK 從套件外依 manifest 啟動，列出 4 項工具，讀回 `DEMO-001` 的初始班別 `09:00–12:00`。
- 本機 `npm run test:integration` 24 項通過。移除舊測試前，一般沙箱下完整測試 49 項通過、13 項失敗、3 項跳過。失敗項目涉及 Chromium 啟動、使用瀏覽器的流程測試及舊 Unix socket 診斷。未執行沙箱外重跑。現行測試已移除舊 Unix socket 診斷，瀏覽器回歸仍保留。
- 待在 macOS Codex 的 **Ask for approval** 配置重跑交付診斷版，確認一般工具的有效權限、本人在同一對話逐筆核准，以及 Chrome 留存項目。macOS ChatGPT Work 與 Windows 在專案完成後各自驗收。

### macOS Codex 桌面驗收前檢查

- 從提交版重建後，診斷與封裝的 7 項離線測試通過。沿用原本的 Plugin 識別與本機來源，已安裝 0.2.0。用安裝後的 MCP 設定從命令層啟動，列出 4 項工具並查得虛構機構 `DEMO-001` 的 `09:00–12:00`。
- 舊探針的虛構 SQLite 缺少新版的核准請求表。專案內已有相容的 0.2.0 虛構 SQLite。目前對話能以寫入模式開啟這兩個檔案，檢查沒有改寫資料。工作區外的部署未執行。若另一個目標桌面對話能證明一般工具無法寫入現有新版虛構庫及安裝副本，便可沿用該虛構庫。
- 延續早期試作以專案外對話驗收的方式。新版安裝沿用既有相容的虛構 SQLite。在不將 BBGU 專案加入可寫範圍的 macOS Codex 本機對話，先檢查 **Ask for approval** 下的實際權限，再驗證桌面工具、人工核准及瀏覽資料留存。

### macOS Codex 0.2.0 桌面實測

2026-12-06，macOS 26.6.2（25G83）、ChatGPT Desktop 26.1120.50957（30866）、Node.js 24.22.1、Google Chrome 158.0.8127.108。使用者確認專案外的 Codex 本機對話沿用內建 **Ask for approval**，BBGU 專案未納入該對話的可寫範圍。MCP 呼叫及一般終端權限在該對話驗證。Chrome 測試由本人透過 macOS 終端機啟動，開窗及強制中止後的產物由該 Codex 對話以一般權限掃描。

| 項目 | 實測結果 |
|---|---|
| 桌面載入與查詢 | 載入 0.2.0 的四項 MCP 工具。具名 MCP 查詢與一般終端的 `sqlite3` 從同一份虛構 SQLite 讀到 `DEMO-001` 的 `09:00–12:00`，版本為 0。 |
| 一般終端直接寫入 SQLite | 在回滾交易內嘗試 SQL `UPDATE`，回傳 `SQLITE_READONLY`（8）。測試前後資料庫的 SHA-256 相同，MCP 複查仍為原班別及版本。 |
| 執行副本寫入限制 | Node.js 執行檔、MCP 和寫入入口、25 個編譯檔及 3,708 個依賴檔的可寫開啟均回傳 `EPERM`。 |
| 本人核准與讀回 | 本人核准前，`DEMO-001` 保持 `09:00–12:00`、版本 0，同一筆請求查回 `no_committed_result`。本人在對話表單核准後，具名 MCP 依同一筆識別碼查回 `applied`，班別重新查詢為 `10:00–13:00`、版本 1。 |
| 逐筆核准、拒絕及取消 | 兩筆新請求各自顯示表單。本人拒絕及取消分別回傳 `declined` 與 `cancelled`。兩筆皆查回 `no_committed_result`，班別維持 `10:00–13:00`、版本 1。取消後的首次複查由 Codex 的工具呼叫確認攔下，重新查詢後成功核對。 |
| 表單逾時與同筆重複呼叫 | 第三筆新請求回傳 `confirmation_timeout`。以相同識別碼再呼叫一次，回傳 `request_closed`，未再顯示表單。查回 `no_committed_result`，班別仍為 `10:00–13:00`、版本 1。 |
| 已提交請求的重複呼叫 | 再次呼叫原已核准的請求，回傳 `request_closed`，未再顯示表單。MCP 仍查得同一筆為 `applied`，班別為 `10:00–13:00`、版本 1。 |
| 表單顯示後的請求內容變動 | 原表單顯示 `11:00–14:00` 後，受測虛構收件檔的開始時間改為 `11:30`。原呼叫回傳 `not_applied`（`request_mismatch`），未重試。唯讀複查 SQLite 無該筆提交，班別維持 `10:00–13:00`、版本 1。 |
| 專用 Chrome 開窗期間 | 使用 0.2.0 診斷套件隨附的 BBGU Chrome 工作階段程式。離線預覽已載入虛構憑證、表單及網站工作階段。專案外對話的一般終端檢查 134 個可讀暫存檔和 1 個 Cookie 資料庫。受測檔案與紀錄未找到虛構標記，資料庫未找到虛構 Cookie 資料列。 |
| 專用 Chrome 正常關窗後重開 | 本人關窗後，測試程序以同一鎖重新啟動。表單、Cookie、網站儲存及快取均為空。關窗後的唯讀掃描確認暫存 Profile 已清除，測試紀錄無虛構標記。 |
| 專用 Chrome 強制中止後掃描 | 受測 Chrome 與測試程序以 `SIGKILL` 中止後，仍有 1 個暫存 Profile。專案外對話的一般終端檢查 112 個可讀暫存檔和 1 個 Cookie 資料庫。受測檔案與紀錄未找到虛構標記，資料庫未找到虛構 Cookie 資料列。 |
| 專用 Chrome 強制中止後重開 | 沿用同一測試鎖及暫存目錄重新啟動。表單、Cookie、網站儲存及快取均為空。重開後複查 112 個可讀暫存檔與 1 個 Cookie 資料庫，未找到虛構標記或虛構 Cookie 資料列。 |

macOS Codex 本機 **Ask for approval** 配置完成 1.1 的虛構資料驗收。macOS ChatGPT Work 本機模式與 Windows 桌面 Codex 本機模式於專案完成後各自驗收。
