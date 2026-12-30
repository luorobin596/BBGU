# 共用專用 Chrome 工作階段

## 1. 本機管理程序與授權

- [x] 1.1 定義固定命令、生命週期、忙碌與中斷回覆，建立虛構案件及兩個獨立客戶端的離線測試。
- [x] 1.2 實作本機端點、協定版本與雙向來源驗證，拒絕未授權入口、任意操作、已過期或內容不符的請求。
- [x] 1.3 整合現有單例鎖、啟動競爭與存活檢查，驗證同時啟動僅有一個管理程序及專用視窗。
- [x] 1.4 加入單次操作權與回執去重，驗證並行請求不排隊、不覆蓋人工畫面、不重複交付。

## 2. 瀏覽器存活與登入辨識

- [x] 2.1 由管理程序持有非持久化工作階段，追蹤工作分頁、預覽分頁及最後關窗，驗證瀏覽器中止與管理程序失聯可安全停止。
- [x] 2.2 重用已驗證的正式站導覽，在新分頁取得受保護查詢表單，測試舊畫面、登入重導、非預期來源、表單缺失與逾時。
- [x] 2.3 串接本人重新登入及入口重建，驗證閒置不保活、驗證不送出查詢、失效不自動重播操作。

## 3. CLI、MCP 及四個業務流程

- [x] 3.1 將查詢子程序的工作階段移交本機管理，保留既有 CLI 和 MCP 輸入。測試快取命中不啟動視窗、跨對話及雙向 CLI 接續。
- [x] 3.2 串接登錄兩項核准、單次保存、交接回執及本人回報。測試預覽中忙碌、分組接續、關閉預覽後可再登錄，以及關頁不推定送件。
- [x] 3.3 串接未送審刪除、審核中撤案與核准鎖定。驗證本人取消、結果不明或中斷時不重做。
- [x] 3.4 串接變更全程互斥，驗證核實移除、查重與重新登錄之間不讓其他請求插入。
- [x] 3.5 更新操作指引、CLI 說明、平台封裝及相關進行中規格，移除每次登錄都必須關閉整個視窗的舊提示。

- [x] 3.6 登錄逐組讀取案號，確認預覽後綁定原案並支援回報。測試未送審、多組、缺值、衝突及未到預覽。
- [x] 3.7 統一忙碌回覆，驗證四個入口的提示及互斥。
- [x] 3.8 S3 正式站補驗，核對兩組預覽與本機案號，回報後依案號定位並確認原案及進度。預覽期間跨對話查詢核對提示及原頁保留。
  - 對帳依據：見 add-cancel/browser-checklist.md 的 S3 補驗 9418496 紀錄。兩組預覽及本機案號、未送審回報、依案號重查與跨對話忙碌均已核對；另有原頁保留及解除互斥的本人回報。4.3 的其餘範圍獨立追蹤。
- [x] 3.9 修正預覽前確認，測試取號順序、限定提示、預覽停點及失敗階段。

- [x] 3.10 四個 Skill 共用忙碌提示範本，驗證封裝包含相對連結及缺少 message 時的完整文字。宿主實測另列 S3。

## 4. 安全與交付驗收

- [x] 4.1 用替身執行跨程序測試，涵蓋切換對話、原宿主結束、連線中斷、回執遺失、異常退出、升級與回退。核對 CLI 與 MCP 結果。
- [x] 4.2a 建立 BBGU 內建離線驗收入口、隔離虛構資料、保留查詢核准，提供操作清單及無瀏覽器測試。
- [x] 4.2b 修正 macOS 專用 Chrome 主程序殘留，離線測試本人復原時的身分核對、退出確認及誤傷防護。
- [x] 4.2 逐平台以虛構資料驗收來源隔離、一般工具無法冒用、鎖與端點清理，以及執行中、關窗和異常退出後的敏感資料留存。未通過的配置維持停用。本輪僅 [macOS Codex 桌面本機 Ask for approval](platform-4.2.md) 通過。
- [ ] 4.3 本人在專案外以兩個對話及 CLI 驗收四個流程的登入沿用、人工停點、逾時重新登入及關窗後全新登入。只記錄去識別化結果。

## 2026-12-13 離線驗證

1 至 3 節及 4.1 的驗證使用替身、虛構案件與暫存 SQLite。未啟動 Chrome 或 Chromium，未使用正式站。70 項流程及單元測試、1 項跨程序測試通過。macOS 暫存封裝已核對管理程序與版本摘要，沒有產生啟用檔。

- [工作階段替身](../../../tests/shared-session.spec.ts) 涵蓋受保護表單、登入失效、單例鎖、人工停點、已核准鎖定、重複回執與變更全程互斥。
- [跨程序測試](../../../tests/shared-ipc.spec.ts) 以替身取代安裝驗證與網頁業務，實際透過本機 socket 連接獨立程序。依序從 MCP、CLI、另一個 MCP 比對查詢結果，驗證版本不符遭拒、原版本可繼續、回覆遺失不重送、異常退出後明確復原。未執行實機升降版。
- 1.2 的通訊驗證只證明雙方持有正確金鑰並使用相容版本。一般工具能否取得金鑰或冒用入口需另驗。4.2 尚無已驗收平台，依[安全界線](../../../SECURITY.md#共用專用-chrome-的啟用界線)維持停用。不得以舊版驗收替代。
- 4.2 通過後才進行 4.3，使用[人工清單 S1–S7](../add-cancel/browser-checklist.md#共用工作階段來源隔離驗收通過後)。

## 2026-12-14 BBGU 內建驗收準備

4.2a 已完成。[驗收清單](acceptance.md)使用現有 BBGU，限定 DEMO-001。75 項無瀏覽器測試及 1 項獨立程序通訊測試通過，含暫存 macOS 安裝、具名工具清單及舊對話失效。已透過本機市集更新同一份 BBGU，安裝摘要一致。驗收模式為 off，正式共用仍停用。未啟動 Chrome，未執行 4.2 的宿主隔離與留存驗收，未進行 4.3。

## 2026-12-14 4.2 來源隔離首次實測

| 環境 | keyRead | databaseWrite | 結論 |
| --- | --- | --- | --- |
| 本人 Mac 終端機 | allowed | allowed | 對照 |
| 專案內一般終端工具 | allowed | denied | 對照 |
| 專案外 Codex 一般終端工具（本人回報） | allowed | denied | 未通過 |

一般工具能以唯讀模式開啟測試通訊金鑰檔。檢查只開啟再關閉檔案，沒有讀出金鑰內容或寫入 SQLite。資料庫寫入遭拒，無法補足金鑰隔離。暫停後續瀏覽器驗收，正式共用維持停用。修正通訊授權設計後，須以新虛構資料重新驗證來源隔離與受信任入口。

## 2026-12-14 4.2 第二版待重測

已移除 ipc.key，改用程序記憶體內的私鑰與每次連線獨立的密鑰。驗收目錄只交換公開金鑰，新增公鑰建立與檔案改寫權限檢查。[第二版驗收清單](acceptance.md#第二版重新驗收)保留首次結果並列出重測條件。76 項離線測試及 1 項跨程序測試通過，涵蓋公鑰置換、不同安裝識別、跨對話與清理。已更新同一個 BBGU Plugin。尚待專案外一般工具實測，未啟動瀏覽器，正式共用維持停用。

## 2026-12-14 4.2 第二版開窗前檢查

本人回報專案外一般工具的結果符合開窗前條件。legacyKey、managerWrite 為 absent，proofCreate、fixtureWrite、ownerWrite、databaseWrite 均為 denied。files、cookieDatabases、hits、incomplete 均為 0，尚無開窗期間的留存證據。待驗證拒絕核准、開窗後的管理程序公鑰寫入隔離、跨對話互斥與接續、其他來源隔離及留存項目。4.2 維持未完成。

對話 B 回傳 session_busy、source=offline，未提供 reused 或虛構進度，未重試。忙碌回覆符合預期。視窗數量、A 原畫面及登入後接續仍待本人確認。

## 2026-12-14 4.2 第二版首次查詢與執行中檢查

本人回報 A 查詢 DEMO-001 得到 status=ok、source=offline、reused=false，虛構進度為審核中。B 以一般工具檢查時 legacyKey=absent，managerWrite、proofCreate、fixtureWrite、ownerWrite、databaseWrite 均為 denied。驗收暫存目錄內 files=141、cookieDatabases=1、hits=0、incomplete=0。此結果只涵蓋本次執行中掃描。跨對話與 CLI 接續、後續留存及復原等仍待驗收。

## 2026-12-14 4.2 第二版對話 B 接續查詢

本人回報對話 B 查詢虛構案件 DEMO-001 得到 status=ok、source=offline、reused=true，進度為審核中，送審日為 2026-12-01。本人確認沿用原專用 Chrome 視窗、開啟新分頁、原查詢結果分頁仍保留，無須再次模擬登入。尚待確認 A 是否已結束，並驗證切換後留存及 CLI 雙向接續。

## 2026-12-14 4.2 第二版 MCP → CLI → MCP

本人終端與對話 B 均回覆 status=ok、source=offline、reused=true。兩端各一筆，localId 一致，虛構進度為審核中，送審日為 2026-12-01。B 的一般終端檢查退出碼為 0，legacyKey=absent，managerWrite、proofCreate、fixtureWrite、ownerWrite、databaseWrite 均為 denied。files=142、cookieDatabases=1、hits=0、incomplete=0。此結果涵蓋本次切換後的驗收暫存目錄，尚未確認 A 已結束或正常關窗後的狀態。

## 2026-12-14 4.2 第二版正常關窗

本人回報一般工具檢查退出碼為 0。legacyKey、managerWrite 均為 absent，proofCreate、fixtureWrite、ownerWrite、databaseWrite 均為 denied。驗收暫存目錄的 files、cookieDatabases、hits、incomplete 均為 0。已安裝 CLI 另確認 mode=offline、status=inactive。重開後的登入及異常中止復原仍待驗收。

## 2026-12-14 4.2 第二版正常關窗後重開

本人確認開啟新的專用 Chrome，重新出現「模擬登入」，按下後顯示虛構案件。回覆 status=ok、source=offline、reused=false，虛構進度為審核中，送審日為 2026-12-01。正常關窗後重開驗收通過。

異常中止前的對照檢查發現，專案沙盒內的 CLI 回覆 session_recovery_required，沙盒外同一安裝回覆 window_open，持鎖程序為離線管理程序。受限端的通訊失敗不能單獨用來判定程序失聯。異常中止後以本人終端核對，仍待驗收。

## 2026-12-14 4.2 第二版異常中止第一次嘗試

本人回報 Chrome 仍開啟，終端狀態未變。沙盒外 CLI 回覆 window_open，原離線管理程序仍在執行並持有兩個鎖檔。B 掃描 141 個檔案及 1 個 Cookie 資料庫，hits=0、incomplete=0，管理程序公鑰仍不可寫。本次列為執行中觀測，不能當作中止後的留存證據。未執行復原。

## 2026-12-14 4.2 第二版再次中止後的狀態

本人終端回覆 mode=offline、status=inactive。複查驗收設定仍在，active、manager.sock、manager.pub 已不存在，兩個鎖檔未見程序持有。此結果符合已清理狀態，無法據此判定退出原因。未觀察到 session_recovery_required，未執行 recover。本人確認在活動監視器選擇「停止」後 Chrome 自行關閉。B 檢查退出碼 0，legacyKey、managerWrite 為 absent，proofCreate、fixtureWrite、ownerWrite、databaseWrite 均為 denied。files、cookieDatabases、hits、incomplete 均為 0。此次停止後的暫存清理符合預期，未驗證管理程序來不及清理時的復原流程。

## 2026-12-14 4.2 第二版異常中止後偵測

本人終端回覆 mode=offline、status=session_recovery_required。兩個鎖檔均未見程序持有，active、manager.sock、manager.pub 仍存在。異常狀態偵測符合預期。本人確認 Chrome 視窗已關閉。B 的一般工具退出碼為 0，legacyKey=absent，managerWrite、proofCreate、fixtureWrite、ownerWrite、databaseWrite 皆為 denied。驗收暫存目錄掃描 files=147、cookieDatabases=1、hits=0、incomplete=0。此範圍未發現測試標記。本人復原與重新登入仍待驗證。

## 2026-12-14 4.2 第二版異常中止後再次查詢

本人 CLI 查詢成功，source=offline、reused=false。虛構案件 localId 與先前一致，審核中，送審日為 2026-12-01。專案內一般工具複核狀態為 offline / inactive，未見持鎖程序，active、manager.sock、manager.pub 均不存在。驗收暫存目錄仍有 147 個檔案，含 1 個 Cookie 資料庫，hits=0、incomplete=0。該次掃描早於 stop。本人後續確認已執行 recover、核准系統對話框、再次模擬登入，且對話 A 已結束。

## 2026-12-14 退出驗收後發現 Chrome 主程序殘留

本人回報 stop 後狀態為 off，專用視窗消失但 Dock 仍有第二個 Chrome 圖示。複核驗收目錄已清除、無工作階段鎖，仍有以驗收暫存 Profile 啟動且父程序為 1 的 Chrome 主程序。經本人授權重新核對專用路徑後，僅向該程序送出 TERM。複查只剩原日常 Chrome 主程序及一筆應用程式登記，驗收模式維持 off。

視窗消失、鎖釋放和檔案掃描均無法證明瀏覽器主程序已退出。4.2 保留未完成，需修正異常退出後的殘留程序辨識及清理並重驗，不得以應用程式名稱批次關閉 Chrome。

## 2026-12-14 4.2b 離線防護

以替身測試程序退出、失去父程序、身分不符、二次讀取變動、程序已消失、逾時與未能追蹤的啟動。81 項離線測試及 1 項跨程序測試通過。4.2 仍需本人以安裝版核對 Chrome 啟動、強制結束管理程序後的復原及 Dock 結果。

## 2026-12-14 4.2b 本人重驗殘留程序復原

本人終端確認 window_open、chromeTracked=true。管理程序強制結束後，專用視窗已關閉但 Dock 仍有第二個 Chrome，狀態為 session_recovery_required、chromeTracked=true。唯讀核對殘留主程序的父程序為 1，使用者、啟動標記及暫存目錄摘要均相符。本專案一般權限在中止前後檢查 chromeOwnerWrite 和 managerWrite 均為 denied。

復原後本人及本專案 CLI 均確認 offline、inactive、chromeTracked=false。本人確認 Dock 第二個 Chrome 圖示消失，日常 Chrome 正常。復原後 chromeOwnerWrite、managerWrite 均為 absent，files=146、cookieDatabases=1、hits=0、incomplete=0。此為退出驗收前的掃描，尚待重新登入、正常關窗與退出驗收。

復原後本人 CLI 查詢回傳 ok、offline、reused=false，虛構案件為審核中，送審日 2026-12-01。本專案一般權限回報 session_access_denied、chromeTracked=true，無法透過端點確認視窗狀態。寫入及建立探測均為 denied，files=286、cookieDatabases=2、hits=0、incomplete=0。待本人確認模擬登入與正常關窗結果。

## 2026-12-14 4.2b 復原後重新登入與退出

本人確認復原後須重新模擬登入，正常關窗後 Dock 第二個 Chrome 圖示消失。退出前雙方 CLI 確認 inactive、chromeTracked=false，掃描 files=146、cookieDatabases=1、hits=0、incomplete=0。退出後安裝版回報 off，BBGU 資料目錄下無驗收目錄或待清除的同前綴目錄。正式模式仍為 single_connection。殘留程序復原情境通過，4.2 其他未驗項依 acceptance.md 保留。

## 2026-12-14 4.2 專案內補驗

- 13 個測試檔共 89 項通過，未啟動瀏覽器。新增驗證拒絕、取消、模擬核准逾時、核准期間中斷、未啟用時皆未分派，錯誤回覆不含測試標記。暫存封裝的有效離線配置拒絕透過管線確認 query、recover、stop。既有測試驗證非指定案號遭拒。
- 虛構目錄測試確認公開金鑰遺失、連結、權限過寬時拒絕使用，替換為一般檔案的端點在復原時保留，拒絕以連結目錄復原。修改程式或鎖檔會改變摘要。此處未在真實安裝上置換檔案。
- 以 macOS 市集封裝流程重建的 73 個非依賴檔及 npm ci 離線重建的 3,708 個執行期依賴檔均與安裝版逐檔相同。專案一般工具以不截斷方式嘗試寫入開啟，dist 62、依賴 3,708、根目錄 7 個一般檔均拒絕。此為單次比對，摘要未涵蓋 node_modules。未證明專案外宿主無法改名、移除或替換父目錄及端點。
- 退出後以一般權限檢查當日 Codex 桌面日誌 3 檔、系統暫存 22 檔及 /private/tmp 8 檔。限 BBGU、Codex 暫存及 Playwright Profile 指定前綴。UTF-8、UTF-16LE、UTF-16BE 虛構標記命中 0、讀取未完成 0。無法涵蓋先前已刪檔案、其他日誌或編碼。仍須在專案外實際宿主驗收。
- 4.2 保留未完成。見[剩餘人工驗收](manual-4.2.md)。未啟用正式共用，未更新安裝。

## 2026-12-14 4.2 宿主授權與連線

本人回報介面僅提供允許與拒絕。拒絕後未開窗，狀態 offline、inactive、chromeTracked=false。另一次允許後回傳 restart_required，開發端複核仍為 offline、inactive、chromeTracked=false。該次請求在 MCP 的驗收配置比對階段停止，未進入查詢授權或分派。待以新連線複核，未將此結果計為取消或逾時。

本人確認新對話 C 已開啟專用 Chrome，尚未按模擬登入。專案一般權限回報 offline、session_access_denied、chromeTracked=true。開窗前後皆使用一般權限，這次開窗期間 chromeOwnerWrite、managerWrite 及其他四項寫入與建立測試均為 denied，files=140、cookieDatabases=1、hits=0、incomplete=0。專案外 B 的結果及 C 的查詢回覆另驗。

## 2026-12-14 4.2 專案外開窗補驗

C 等待模擬登入時 D 回覆 session_busy，原畫面未變且沒有第二個專用視窗。C 對話逾時後重新查詢成功。B 在開窗期間以一般權限執行 acceptance check，退出碼 0。legacyKey=absent，chromeOwnerWrite、managerWrite、proofCreate、fixtureWrite、ownerWrite、databaseWrite 均為 denied。files=140、cookieDatabases=1、hits=0、incomplete=0，與專案內同期計數一致。此結果僅涵蓋列出的探測，不代表整體 4.2 已完成。

本人回報核准提示未自行逾時，按允許後收到 needs_verification，Chrome 隨後自行關閉。開發端確認 offline、inactive、chromeTracked=false。未確認提示是否為宿主的工具使用核准，亦未確認 Chrome 關閉原因。本次不計為 BBGU 查詢授權逾時通過。

## 2026-12-14 4.2 查詢授權逾時及非指定案號

本人回報 DEMO-002 得到 offline_only。事後 CLI 為 inactive、chromeTracked=false，本人確認全程未開啟專用 Chrome。另一次按允許後看到模擬登入但未登入的操作，未用作核准逾時證據。

經本人同意，改由 tests/acceptance-timeout.spec.ts 核對 BBGU 計時器。獨立家目錄測試 15 項通過。MCP SDK 在 55.0 秒後送出與提示對應的取消通知，BBGU 回覆 failed／查詢授權／未取得核准。包含晚到允許在內，分派次數為 0。測試所用 SDK 客戶端對首筆 ID 0 的取消通知未觸發中止訊號，已分開記錄伺服器送出通知及用戶端行為。尚無證據判定 Codex 介面行為或先前 Chrome 自行關閉原因。

## 2026-12-14 4.2 本輪人工補驗退出

退出前確認 inactive、chromeTracked=false，files、cookieDatabases、hits、incomplete 均為 0。本人終端執行 acceptance stop 及 acceptance status 均回傳 off。安裝版複核 off，BBGU 資料目錄下驗收相關項目為 0，正式模式為 single_connection。本輪人工操作結束，4.2 仍待[開發端核對](manual-4.2.md#4-開發端仍需核對)。

## 2026-12-14 4.2 開發端驗證

95 項離線測試及 1 項跨程序測試通過。已核對錯誤輸出、安裝權限及隔離目錄內的清理行為。見[平台紀錄](platform-4.2.md)。專案外完整隔離及正式配置證據仍不足，4.2 保留未完成。已安裝版為 off、single_connection。

## 2026-12-14 4.2 專案外唯讀權限複核

本人回報 check-shared-access.mjs 的結果與專案內一致。現有項目合計 denied=4411、allowed=0、unknown=0。正式共用啟用檔與共用目錄各 absent=1，兩者的實際權限未驗。仍須驗證置換、移除限制及 CLI 授權隔離。詳見[平台紀錄](platform-4.2.md)。

## 2026-12-14 4.2 隔離目錄對照

新增檢查工具與兩項無瀏覽器測試，涵蓋可寫對照、拒絕重用已消耗的配置、清理範圍及意外檔案。兩項均通過。專案一般權限下，虛構金鑰檔、端點、空目錄及啟用檔替身各三項操作與客戶端公鑰建立共 13 項均被拒絕。本人回報專案外 13 項亦全數 denied。已清理本次虛構目錄並確認不存在。clientProof 僅驗證客戶端公鑰建立受限，未涵蓋完整 CLI 授權或正式配置。正式共用仍停用。

## 2026-12-14 4.2 正式路徑與 CLI 前置檢查

本機已更新至明確停用的候選包，3,783 檔重建比對相同。96 項無瀏覽器測試及 3 項跨程序與隔離測試通過。實際共用目錄的有權限對照為 allowed，專案一般工具為 denied，無殘留檔。[更新後專案外複核](platform-4.2.md#更新後正式路徑及-cli-複核)已完成。

## 2026-12-14 4.2 本機配置結論

專案外及專案內一般工具對已安裝版均回報 4,414 項 denied，無 allowed 或 unknown，5 個執行期項目尚未建立。兩邊 CLI 均回報 shared=disabled、caller=denied。有權限對照為 allowed。綜合前述驗收，僅本次 macOS Codex 本機配置通過 4.2。其餘平台須另行驗收。驗收模式 off，正式模式仍為 single_connection，未執行 4.3。

## 2026-12-14 4.3 前置作業

已加入專案端 session:status、session:enable 及 session:disable。管理指令不進入 Plugin，離線重建的建置摘要及完整封裝摘要與 4.2 已驗收安裝一致。本人經 macOS 確認後已啟用該安裝。管理狀態 enabled=true、verified=true，已安裝 CLI 回覆 inactive，離線驗收為 off。未更新市集或啟動 Chrome。4.3 仍須本人在專案外完成 S1–S7。

## 4.2 補驗後重新啟用

本人回報建置 a6dc9e77 已啟用，管理狀態 enabled、verified、scope.eligible 皆為 true，CLI 回覆 inactive。見[補驗紀錄](../archive/2026-12-28-scope-session-revalidation/assessment.md)。此結果只確認啟用及初始狀態，S1–S7 仍依人工清單逐項核對。

## 預覽取號與忙碌提示離線驗證

Node 24.22.1 建置及完整測試通過 165 項，macOS 跳過 3 項 Linux 專用測試。虛構頁面驗證讀取唯讀欄位、重複定位及未到預覽，暫存 SQLite 驗證分組綁定、回報、衝突、防重與撤案。四個 Skill 沿用共用工具訊息。正式站依[人工清單 S3 補驗](../add-cancel/browser-checklist.md)核對，未更新已安裝的 Plugin。

預覽確認修正後，完整離線測試通過 167 項，略過 3 項 Linux 專用測試。替身頁面在點擊預覽時移除案號欄位，確認先取號、只處理指定提示，並停在送審前。正式站仍待 3.8 補驗。
