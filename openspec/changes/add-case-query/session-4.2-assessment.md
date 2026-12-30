# 查詢證據的 4.2 補驗判定

前版由 Git `54f3bae` 重建，建置摘要為 `2ade8c2510fe2cb0488947a59175872143246b6cb584a0e2ce501c109493a6a4`，符合前次驗收。新版建置為 `11877fe2aa82419c9df07ed5812d0632d1d19850423c8134bffe8a72a65f17bb`，封裝為 `12d2d7ded915c7a35a2f4836e4d67f5427a9ff73938632ad11661f9a3b69e2de`。

宿主摘要 `2cbd80fa700202255b312e28d7d29e6e953eeb9ac5083d975f82a143d5f13506` 與前版一致。依賴摘要與基準一致。重建新版與安裝版逐檔比對無差異，市集及安裝版封裝摘要一致。13 個 Hono JavaScript 檔案內容相同，權限對齊為 0644。

## 範圍

相對前版僅變更 CLI 查詢輸出、MCP 查詢、紀錄層唯讀歷史、查詢流程與證據模組及 Case Query Skill。共用通訊、授權、隔離、瀏覽器生命週期及復原程式未變。沿用[前次宿主隔離證據](../add-shared-browser-session/platform-4.2.md)及[278475f 補驗紀錄](../archive/2026-12-28-scope-session-revalidation/assessment.md#278475f-機構與撤案補驗)。

專案一般權限檢查回報上層 14、程式 100、依賴 4309、Node 1、啟用檔 1、共用項目 2 均 denied，4 項 absent，allowed 與 unknown 均為零。CLI 回報 shared=disabled、caller=denied。安裝模組以虛構資料及暫存 SQLite 驗證完整查無、清單不完整、衝突及 MCP 歷史回執回傳。正式站及對話驗收另行進行。

完整測試 229 通過、3 略過。封裝更新時另驗證 13 個 Hono 程式檔權限正規化不影響原始內容。此次保留原宿主隔離與共用生命週期證據，限上述精確封裝及宿主摘要。

本人確認啟用後，`enabled=true`、`verified=true`、`scope.eligible=true`，CLI 回覆 `inactive`。對話驗收仍待進行。

## 204f0e8 歷史查詢及中斷補驗

更新前的安裝摘要與上一筆紀錄相符，宿主摘要已不同。新版建置 `fc78a9f3b60e93b8327a4ac074fb587a3528d76ee234fbd410439f95850f3c5d`，安裝摘要 `38daf5f3e173e0bb400a29061879d9ee56d0c3c153bb886747232f57a3dc3baa`，宿主摘要 `7541e466ce82e1c85305672a68755a52b90ce08adf0507dd45d204eebcf7c1fb`。

- 共用操作新增查詢失敗時的進度快照。未變更端點、授權、視窗控制或復原流程。完整回歸 233 通過、3 略過。安裝版 77 個程式及指引檔案與建置相同，依賴摘要符合基準。安裝模組搭配虛構平台及暫存 SQLite 的 7 項查詢測試通過，含 MCP 及 CLI 輸出。
- 專案內一般權限 4427 項 denied，4 項 absent，allowed 與 unknown 均為零。共用停用、caller denied、離線 off。虛構隔離 13 項 denied，專案內測試目錄已回收。2026-12-30 核對專案外對話原始工具紀錄，三項均使用預設權限，退出碼均為 0，計數、呼叫端及 13 項隔離結果與專案內一致。虛構目錄已回收。
- 市集硬連結自然歸零後，13 個 Hono 程式檔經內容比對還原 0644，兩份封裝摘要一致。
- 本人確認啟用後 enabled、verified、scope.eligible 均為 true，CLI 回覆 inactive。7.2、10.5 另驗。
