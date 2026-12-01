# BBGU 安全與隱私

## 資料與人工操作

- 具名 MCP 業務工具限制歷史與設定的查詢範圍及回應欄位。Agent 更新資料須由本人明示確認，並透過具名受控 MCP 工具執行。SQLite 與專用 Chrome Profile 存於本機。適用 SQLite 唯讀例外的配置允許一般工具看到完整案件編號等 MCP 回應未提供的欄位。
- 不向 Agent 提供原始 DOM、截圖、表單全文、Cookie、Session Token、登入憑證、任意 SQL 或通用瀏覽器操作。錯誤和日誌限安全欄位，stdio 的 stdout 專供協定傳輸。
- 正式環境停用可能含敏感內容的 Screenshot、Trace、HAR 和 Debug Log。原始錄製、資料庫與 Profile 放在 repo 和安裝包之外。
- 本人在專用 Chrome 完成登入、OTP 或 CAPTCHA。正式送件、撤案與註銷的最後一步皆由本人操作。頁面狀態或送審結果不明時停止並保留待核對。

## 宿主驗收

以虛構資料逐一驗證客戶端、執行模式與作業系統。在載入診斷 Plugin 的同一工作階段驗證 MCP 查詢、本人確認後的更新與讀回，以及一般工具不能直接寫入同一份 SQLite 或讀取專用 Chrome Profile 測試檔。macOS 與 Windows 的桌面 Codex 本機模式，以及 macOS 的 ChatGPT Work 本機模式，允許一般工具直接讀取 SQLite。其他模式須拒絕直接讀取。另檢查診斷工具回覆、例外、宿主日誌與除錯產物是否出現測試標記。Browser Use 與 Computer Use 的使用者設定及視窗控制不列入 BBGU 驗收。

桌面 stdio 轉接只傳送具名工具協定，SQLite 寫入權限由在現有 OS 帳號下獨立執行的 BBGU 服務持有。核准入口須獨立於桌面工具，服務只接受本人對指定變更的一次核准。驗收使用現有系統權限，確認一般終端與檔案工具受 Codex 應用層沙箱限制。

記錄客戶端版本與權限配置。隔離實測通過後，才在該配置啟用 Agent 的正式站工作流。尚未驗證或隔離失敗的環境僅用於離線測試，正式站可由本人直接使用本機 CLI 入口。
