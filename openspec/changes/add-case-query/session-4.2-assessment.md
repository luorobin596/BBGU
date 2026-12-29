# 查詢證據的 4.2 補驗判定

前版由 Git `54f3bae` 重建，建置摘要為 `2ade8c2510fe2cb0488947a59175872143246b6cb584a0e2ce501c109493a6a4`，符合前次驗收。新版建置為 `11877fe2aa82419c9df07ed5812d0632d1d19850423c8134bffe8a72a65f17bb`，封裝為 `12d2d7ded915c7a35a2f4836e4d67f5427a9ff73938632ad11661f9a3b69e2de`。

宿主摘要 `2cbd80fa700202255b312e28d7d29e6e953eeb9ac5083d975f82a143d5f13506` 與前版一致。依賴摘要與基準一致。重建新版與安裝版逐檔比對無差異，市集及安裝版封裝摘要一致。13 個 Hono JavaScript 檔案內容相同，權限對齊為 0644。

## 範圍

相對前版僅變更 CLI 查詢輸出、MCP 查詢、紀錄層唯讀歷史、查詢流程與證據模組及 Case Query Skill。共用通訊、授權、隔離、瀏覽器生命週期及復原程式未變。沿用[前次宿主隔離證據](../add-shared-browser-session/platform-4.2.md)及[278475f 補驗紀錄](../archive/2026-12-28-scope-session-revalidation/assessment.md#278475f-機構與撤案補驗)。

專案一般權限檢查回報上層 14、程式 100、依賴 4309、Node 1、啟用檔 1、共用項目 2 均 denied，4 項 absent，allowed 與 unknown 均為零。CLI 回報 shared=disabled、caller=denied。安裝模組以虛構資料及暫存 SQLite 驗證完整查無、清單不完整、衝突及 MCP 歷史回執回傳。正式站及對話驗收另行進行。

完整測試 229 通過、3 略過。封裝更新時另驗證 13 個 Hono 程式檔權限正規化不影響原始內容。此次保留原宿主隔離與共用生命週期證據，限上述精確封裝及宿主摘要。

本人確認啟用後，`enabled=true`、`verified=true`、`scope.eligible=true`，CLI 回覆 `inactive`。對話驗收仍待進行。
