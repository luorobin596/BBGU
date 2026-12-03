# 本機 CLI 與 MCP 介面工作清單

## 1. 實作與驗收

- [ ] 1.1 驗證 BBGU 的 SQLite 寫入限制與瀏覽資料隔離。從載入診斷 Plugin 的同一桌面工作階段查詢虛構 SQLite，確認一般工具可讀但直接寫入遭拒，BBGU 在本人逐筆核准後能更新並由具名工具讀回。用虛構登入、表單與案件資料檢查 Chrome 執行中、本人關窗及意外中止後的暫存檔和產物。可讀檔案不得含有虛構敏感資料，新工作階段須重新登入。macOS Codex 本機模式先以內建 Ask for approval 驗收，macOS ChatGPT Work 本機模式交付前依交付配置另驗，Windows 桌面 Codex 本機模式於專案完成後以內建 Ask for approval 另驗。沿用現有系統權限，記錄客戶端版本、執行模式、OS、有效權限與逐項結果。各配置通過後才啟用正式站。
  規格依據：[local-records](../add-local-records/specs/local-records/spec.md)、[portal-browser](../add-portal-browser/specs/portal-browser/spec.md)、[local-interfaces](specs/local-interfaces/spec.md)
  前置工作：[portal-browser 1.3](../add-portal-browser/tasks.md)、[local-records 1.1](../add-local-records/tasks.md)。預估範圍：tests/permissions.spec.ts、scripts/check-access.ts。

- [ ] 1.2 公開受控的 Register MCP 工具。驗證 Schema 並與 CLI 共用 Workflow；stdout 合規、預覽視窗留存、錯誤遮蔽。 驗證：stdio 整合測試與敏感字串檢查。
  規格依據：[local-interfaces](specs/local-interfaces/spec.md)、[portal-browser](../add-portal-browser/specs/portal-browser/spec.md)、[register](../add-register/specs/register/spec.md)
  前置工作：[register 1.5](../add-register/tasks.md)。預估範圍：src/mcp/server.ts、src/mcp/tools/register.ts、tests/mcp-register.spec.ts。

  雲端 stdio 整合已驗證具名 Register 工具、輸入 Schema、遮蔽結果、預覽留存及重入防重。標準入口在宿主未驗收時回傳 `host_unverified`。

- [ ] 1.3 提供具名設定查詢與寫入工具。查詢及更新限已確認機構或班別，驗證欄位白名單。 驗證：測錯誤輸入與授權寫入；別名重查可讀回。
  規格依據：[local-records](../add-local-records/specs/local-records/spec.md)、[local-interfaces](specs/local-interfaces/spec.md)
  前置工作：[local-interfaces 1.1](tasks.md)、[local-records 1.2](../add-local-records/tasks.md)、[local-interfaces 1.2](tasks.md)。預估範圍：src/mcp/tools/settings.ts、src/mcp/server.ts、tests/settings.spec.ts。

- [ ] 1.4 補齊共用入口註冊。四個 workflow 可由 CLI 與 MCP 到達，所有不可逆操作由本人完成。 驗證：列舉工具並比較兩入口合法與非法輸入結果。
  規格依據：[local-interfaces](specs/local-interfaces/spec.md)
  前置工作：[case-query 1.2](../add-case-query/tasks.md)、[cancel 1.1](../add-cancel/tasks.md)、[change 1.1](../add-change/tasks.md)。預估範圍：src/cli/index.ts、src/mcp/server.ts、tests/interface-parity.spec.ts。

## 1.1 實測紀錄

舊試作的 Profile 目錄拒讀結果保留供比對。現行驗收依本工作清單 1.1 的瀏覽資料留存條件。

2026-12-01，macOS 26.6.2（25G83），Node.js 24.22.1。已確認本機 ChatGPT Desktop 版本為 26.1120.50957（30866）。依指定順序，先測同一台 Mac 的 Codex 本機模式，交付前另測 macOS 的 ChatGPT Work 本機模式。Windows 在整個專案完成後另行驗收。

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
| macOS ChatGPT Work 本機模式 | 交付前以同一唯讀條件另行核對桌面來源、Plugin 載入、具名工具呼叫及該工作階段的權限。先前的桌面自動化工具拒絕存取 ChatGPT App。 | 待測。 |
| Windows ChatGPT Desktop 的 Codex 本機模式 | 全部專案完成後，在指定的另一台電腦依同一唯讀條件驗收，並記錄實際版本、執行模式與權限。 | 待測。 |

診斷入口由 [stdio 轉接程序](../../../src/mcp/diagnostics.ts) 與 [獨立服務](../../../src/mcp/diagnostic-service.ts) 組成。服務在指定目錄內建立一份新的虛構資料庫，轉接程序只接收 socket 路徑。可用 `npm test -- tests/permissions.spec.ts` 重跑 stdio 驗證。宿主驗收時由人工核對資料庫與 Profile 所在位置及宿主權限。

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
| 待驗 | 採用新規格的正式瀏覽器實作，以及虛構敏感表單與案件資料的留存檢查。核准畫面顯示後改動收件檔時是否拒絕寫入也待驗。 |

本次驗證涵蓋虛構班別的受控更新流程，OpenSpec 1.1 仍待驗。macOS ChatGPT Work 與 Windows 依原定順序各自驗收。
