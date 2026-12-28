# 本機 4.2 差異紀錄

比對 b75731b 與由 1ca86e3 重建的 macOS 市集封裝。使用固定 Node 24.22.1 及安裝副本的依賴重建，建置與完整封裝 SHA-256 均逐字符合 scripts/session-42.json。現有市集與安裝一致。舊建置 79d8f37d，新建置 a6dc9e77。未更動原核准資料。

| 項目 | 判定與依據 |
|---|---|
| Chrome 生命週期、隔離目錄、復原及通訊加密 | 程式及依賴未變，保留程式層證據。宿主權限仍需獨立核對。 |
| 共用請求及回覆 | protocol 增加 intent 與 adoptIntervals，operations 增加登錄機構核對。補驗跨程序輸入拒絕、納管寫入授權、錯誤回覆及共用接續。 |
| CLI、MCP、紀錄及工作流程 | 查詢摘要、納管、機構衝突停止涉及資料輸出及授權。併入上一項核對，確認衝突不啟動後續流程。 |
| Skill 與參考文件 | 最新提交僅精簡文字。累積變更含工具使用指引，核對確認順序與工具範圍，純文案免驗。 |
| 宿主隔離 | 舊環境僅留整體摘要，目前不同。依原平台紀錄核對版本、權限、專案內外拒寫與呼叫端隔離，不能推斷是特定設定。 |

結論為保留既有證據，暫不恢復共用。管理腳本的虛構資料測試只驗證判定流程。正式資格仍待上述差異釐清。

## 本次 4.2 補驗（已完成）

- 安裝版 dist 的 64 個 JavaScript 檔與本次建置逐檔一致。驗收模式 off，shared disabled。專案內一般權限 caller denied，本人權限對照 allowed。
- 專案內 W_OK 共 4,420 項 denied，allowed 與 unknown 均為 0。共用目錄保留 owner.sqlite，另 4 項 absent。虛構隔離檢查 13 項 denied。
- Playwright 的 shared-session、session-access、session-management、query、query-output、query-session、mcp-register-launch、register 共 54 項通過。session-adoption 3 項通過，包括格式拒絕、MCP 拒絕核准、搜尋及不符不寫入、相符草稿保存與重送、機構衝突停止。未送審時段依 syncDraft 存入 prefill。
- shared-ipc 在一般沙箱兩個程序均 unavailable。本人權限虛構環境通過 1 項，含納管請求跨程序傳遞。此結果不代替一般權限隔離證據。
- 本人回報專案外三項指令退出碼均為 0。一般權限未提權，未呼叫 MCP 或開啟瀏覽器。4,420 項 denied、4 項 absent，allowed 與 unknown 均為 0。CLI 回報 disabled / denied。置換、移除、改名及 clientProof 共 13 項均 denied。與專案內一致。隔離目錄已用專用腳本清理。
- 最終判定：先前待查項目已完成本次限定補驗。現行 Skill 仍要求本人確認及具名工具核准。保留未變動部分的歷史證據。只適用於 macOS 26.7.3、Node 24.22.1、Codex 桌面本機 Ask for approval 與本次記錄的精確封裝及環境。原環境摘要無法定位歷史差異，本次依實測權限判定。啟用時仍須本人核實宿主模式。未重跑正式站操作，4.3 另驗。

## fb3a0cb 本人核實納管局部補驗

以最近通過的 a6dc9e77 封裝逐檔清單比對 23e193e7。兩版環境摘要相同，沿用宿主內外隔離、通訊、復原及留存證據。共用核心與通訊協定無異動。更新前硬連結數量自行降至零，成因未確定。市集 13 個 Hono 檔案內容相同，權限由 0600 還原為與已驗收依賴一致的 0644。重新比對市集與安裝內容及權限差異為零，安裝版程式與 Skill 符合專案建置。

- 一般權限 W_OK 共 4,421 項 denied，allowed、unknown 皆零，共用目錄 4 項 absent。session-access-check 為 disabled / denied。
- 建置後執行 Playwright 的 session-adoption、query、query-output、query-session、shared-session、register、session-management、session-access，共 59 項通過。涵蓋 SQLite 草稿新增與選定綁定、重複採納、過期與拒絕、來源讀回、衝突及一致升級。
- 另以編譯版及虛構 SQLite 驗證取消、逾時、中止、查詢取代、跨連線共五種情境，皆無寫入。使用頁面替身驗證缺表、正常明細、多表、混合缺欄及起訖倒置五種情境，後三項均停止。
- 核對移除流程對本人來源禁用草稿替代，須核對平台全案時段。申請時段仍須最終核准，查詢 Skill 區分預填及實際時段。限本次精確摘要及原宿主配置。正式站納管及 4.3 接續另驗，未自動啟用。

## f0ee128 預覽取號局部補驗

以 fb3a0cb 的原始碼重新編譯並搭配安裝依賴，重建結果與前次核准的建置 23e193e7、完整封裝 44013f64 兩項摘要完全相符。逐檔比對新版 7cd443b3，宿主環境摘要 06412c3a 與前次一致。市集硬連結自行歸零後，逐檔核對內容相同，僅 13 個 Hono 程式檔權限從 0600 還原為原有的 0644。再次比對市集及安裝副本，內容、類型及權限一致。安裝的 dist、Skill 與專案建置一致。

- 瀏覽器差異限登錄頁唯讀取號、確認送審按鈕和來源檢查。沿用 Chrome 存活、隔離、關窗復原和留存證據。共用目錄僅新增 busy.js 固定文字，協定、端點、授權及依賴未變。CLI 及 MCP 輸出忙碌提示，四個 Skill 引用同一欄位。沒有新增回執案號欄位。
- 補驗本機紀錄、登錄、核對及查詢中的案號使用。更新後 79 項測試通過，含虛構頁面、CLI、MCP、共用互斥、跨程序、存取及管理測試。直接以安裝模組及暫存 SQLite 驗證分組回報、衝突、忙碌提示。一般權限 W_OK 合計 4,422 項 denied，allowed 及 unknown 為零，4 項 absent。session-access-check 為 disabled / denied，離線驗收 off。
- 僅適用上述差異及完整摘要。啟用仍須本人確認，S3 正式站補驗另列於 4.3。

本人經 macOS 確認恢復共用，管理狀態 enabled、verified、scope.eligible 皆為 true，已安裝 CLI 回覆 inactive。

## afa68e6 預覽確認局部補驗

更新前以 verify 核實 7cd443b3（完整封裝 05227791）及啟用狀態，保存逐檔摘要供本次比對。更新後建置 67183dd0、完整封裝 22565ab2，環境摘要 06412c3a 與上一版相同。硬連結自行歸零後，核對內容相同的 13 個市集 Hono 程式檔，將權限由 0600 還原為已驗收的 0644。市集及安裝副本最終內容、權限及類型一致，安裝程式與 Skill 符合專案建置。

- 除建置摘要外僅四檔變動。browser/register.js 取號後只確認固定提示，等待送審按鈕即停。cli/register-launch.js、shared/operations.js 和 records/register-launches.js 將停止階段轉為固定代碼。沿用未變更的授權、通訊協定、Chrome 生命週期、復原、資料留存及依賴證據。
- 更新後 87 項離線測試通過，涵蓋提示不符、重複確認、預覽未到達、人工送審停點、CLI、MCP、共用互斥及跨程序操作。另以安裝模組和暫存 SQLite 驗證兩種預覽停止階段、保留首次錯誤及未知階段轉通用代碼。
- 一般權限 W_OK 4,422 項 denied，allowed、unknown 皆為零，共用目錄 4 項 absent。session-access-check 為 disabled / denied，離線模式 off。限本次完整摘要。4.3 的 S3 正式站補驗另行追蹤。

本人經 macOS 確認恢復共用。啟用後 enabled、verified、scope.eligible 均為 true，CLI 回覆 inactive。

## 0081a18 平台手動刪除局部補驗

0496f1d 與 0081a18。更新前建置 67183dd0、封裝 22565ab2 符合前次紀錄，宿主環境摘要已由 06412c3a 變為 0f8e449e，無法只由摘要判定原因。更新後建置 64e230d2、封裝 48e14449。硬連結歸零後，13 個內容相同的市集 Hono 程式檔由 0600 還原為 0644。市集與安裝副本的內容、類型及權限一致，程式與 Skill 符合專案建置。

- 與前次安裝比較，差異集中於 CLI、MCP、紀錄、查詢及手動刪除流程、忙碌文字、建置綁定和 Skill。共用通訊協定、瀏覽器生命週期及依賴未變。
- 完整測試 180 通過、3 略過。另以安裝模組、模擬查詢和暫存 SQLite 核對七種進度查無後拒絕保留防重、核准補記已刪除並解除防重、重放失效。已比對忙碌提示與 Skill 範本一致。
- 專案內一般權限 4,425 項 denied，allowed 及 unknown 為零，共用目錄 4 項 absent。呼叫端 disabled / denied，虛構隔離 13 項 denied，離線模式 off。本人回報專案外三項檢查退出碼均為 0，拒寫統計、呼叫端及 13 項隔離結果與專案內一致。重新核對建置、封裝與環境摘要相符，本次補驗通過。

已回收虛構測試目錄並恢復共用。enabled、verified、scope.eligible 均為 true，CLI 回覆 inactive。

## 6ee4dbb 案件查詢局部補驗

更新前 64e230d2、封裝 48e14449 啟用且驗證通過。第一階段建置 ba4aceed、封裝 23a5ed71，宿主摘要沿用 0f8e449e。硬連結歸零後還原市集 13 個 Hono 程式檔權限至 0644，市集、安裝的類型、內容及權限一致，程式和 Skill 符合專案。

- 逐檔差異限查詢與定位 MCP、查詢流程、共用協定的 localOnly 參數、建置綁定及三個 Skill。沿用未變動的宿主隔離、通訊授權、瀏覽器生命週期、復原及資料留存證據。
- 完整測試 182 通過、3 略過。直接以安裝模組及虛構 SQLite 驗證協定拒絕型別錯誤、額外欄位、平台意圖、強制更新及註銷查證衝突。僅查本機命中和零筆均未取得瀏覽器，拒絕核准不執行。
- 一般權限 4,425 項 denied，allowed 與 unknown 均為零，共用目錄 4 項 absent。呼叫端 disabled / denied，離線 off。限此次完整摘要。S3 自然語言工具選擇待人工驗收，第二階段候選資料揭露另驗。

啟用後 enabled、verified、scope.eligible 均為 true，CLI 回覆 inactive。

## 4cbf84f 原案定位局部補驗

合併 b4910c0。更新前 ba4aceed、封裝 23a5ed71 已驗證且啟用，CLI 閒置。更新後 f4f35bd0、封裝 5f21da58。硬連結歸零後將市集 13 個 Hono 程式檔由 0600 還原至 0644。市集及安裝的內容、類型及權限一致，程式及 Skill 符合建置。

- 宿主摘要 0f8e449e 未變。七項差異限定位 MCP、原案進度檢查、共用摘要及查詢流程、建置綁定、Change 與 Cancel 指引。沿用原宿主隔離、共用協定、通訊授權、依賴、瀏覽器生命週期及復原證據。
- 合併後三個 change 嚴格驗證通過，完整測試 183 通過、3 略過。直接用安裝模組與暫存 SQLite 驗證未驗證宿主拒絕、多筆候選限識別碼、案號、進度與機構時段、單筆重新定位。變更和註銷遇已核准或進度未明停止，拒絕核准不分派，已移除的原案再次註銷停止。
- 一般權限 4,426 項 denied，allowed 與 unknown 均為零，共用目錄 4 項 absent。呼叫端 disabled / denied，離線 off。僅適用本次完整摘要。S3 暫緩，S4、S5 正式站人工驗收另記。

恢復共用後 enabled、verified、scope.eligible 均為 true，CLI 回覆 inactive。

## aec672b 納管資格局部補驗

更新前 f4f35bd0、封裝 5f21da58 已啟用且驗證通過，關窗後 CLI 回覆 inactive。更新後建置 10f53962、封裝 7af9f29d。市集硬連結歸零，13 個內容相同的 Hono 檔案由 0600 還原為 0644，市集與安裝內容、類型及權限一致，程式與 Skill 符合專案。

- 宿主摘要 0f8e449e 相同。九項差異限核對頁、明細讀取、移除流程及工具描述、SQLite 結構與紀錄、查重及重登工作流程、建置綁定。沿用宿主隔離、通訊與核准機制、依賴、Chrome 生命週期及復原證據。
- 提交版完整測試 204 通過、3 略過。安裝模組以暫存 SQLite 及虛構平台回應驗證本人核實原案 C 班改 A 班。無瀏覽入口及明細一致可交接，衝突與讀取失敗各有原因並停止，未確認不重登，核實移除後解除原案防重並交付 A 班。另驗舊回執及新原因重開後讀回、候選欄位、選案、已核准鎖定、進度未明及拒絕核准。
- 一般權限 4,426 項 denied，allowed、unknown 為零，共用目錄 4 項 absent。呼叫端 disabled / denied，離線 off。僅適用以上完整摘要，S5 正式站待本人重驗。

恢復後 enabled、verified、scope.eligible 皆為 true，CLI 回覆 inactive。

## 4b7b086 刪除中斷查證補驗

原封裝 7af9f29d。更新後建置 cebff7143de5e2c0c913e5044a354bb1d74110158370e461aacac369065abe4d，封裝 7b1e34f87f758e512e9a3f816b47e91ef94d16097b0b3af95ea02c2a6da00399，宿主 4e04c53f40080e23668a7d608a09dc60313fd79edfed1783ad50e9a4323d65b1。硬連結自然歸零，市集 13 個 Hono 程式檔內容與安裝版相同，權限由 0600 還原至 0644。兩份封裝摘要相同，安裝程式與 Skill 共 76 檔和工作區一致。

- 宿主摘要已改變，重新核對本機 Codex 專案內與本人回報的專案外一般權限。各 4426 項 denied、allowed 及 unknown 為零，共用 4 項 absent。呼叫端 disabled / denied，兩處虛構隔離各 13 項 denied。另一次使用者回報 caller allowed 與虛構 13 項 allowed 的配置只作對照，不適用共用資格。兩組虛構目錄皆已回收。離線模式 off。
- 依賴摘要相同，Chrome 生命週期、共用協定、通訊及復原程式未改。提交版 81 項測試通過，含授權邊界與跨程序通訊。安裝模組以虛構資料與暫存 SQLite 另驗 29 項通過，涵蓋原案查核、拒絕、過期、一次性核准、回執變動及補記不重登。未操作正式站。只適用本次摘要及受隔離的宿主配置。正式對話自主查證待驗。

本人確認啟用後 enabled、verified、scope.eligible 均為 true，CLI 回覆 inactive。

## 9418496 同案進度與查詢頁補驗

由 e8a1ec8 已驗封裝 7b1e34f8 更新，含 4ddff40 和 9418496。建置 c2c5172783e7d379fe61b0cc89e38bd5b12122d92ee00126a8bd78dc468747a4，封裝 91b1d8fd2e27ce6b5218356c41effa4657c56540f0150d25f32f7beaa33291cd，宿主 4e04c53f40080e23668a7d608a09dc60313fd79edfed1783ad50e9a4323d65b1。硬連結自然歸零後，市集 13 個內容相同的 Hono 檔案由 0600 還原為 0644。市集與安裝摘要相同，安裝版程式及 Skill 共 76 檔與工作區一致。

- 宿主及依賴摘要未變。查詢頁移除填表前的結果提示判斷，保留送出後的案號、進度及清單檢查。未變動共用通訊、核准機制、Chrome 生命週期和復原。沿用相同宿主的專案外隔離與置換測試證據。專案內一般權限 4426 項 denied，allowed、unknown 均為零，4 項 absent。啟用前 disabled / denied，離線 off。
- 完整回歸 217 通過、3 略過。安裝模組 54 項通過，含填表前有舊提示且送出時移除的虛構頁面、案號不符、已核准鎖定、同案缺明細寫回、重開定位、刪除交接及變更重登。未驗正式平台回應時序。正式對話查證及中斷補記待本人驗收。

本人確認啟用後 enabled、verified、scope.eligible 均為 true，CLI 回覆 inactive。

## 63572ef 單筆進度清單補驗

由 a27a2f7 已驗封裝 91b1d8fd 更新。建置 ff0c9e105c3aba29f551276fdba2ea04d38276ef640184cfcbdec270bbb45d89，封裝 2129790b71675eae7a8b34e9baf18b4d10f40b9b2b1333fa80c903f3df9b8437，宿主 4e04c53f40080e23668a7d608a09dc60313fd79edfed1783ad50e9a4323d65b1。硬連結自然歸零後，市集 13 個相同 Hono 檔案由 0600 還原為 0644。市集與安裝摘要一致，安裝版程式及 Skill 76 檔與專案一致。

- 交付程式僅變更 query-command。宿主與依賴摘要相同，共用通訊、授權、隔離、復原、Chrome 生命週期未變，沿用同宿主隔離證據。專案內一般權限 4426 項 denied，allowed、unknown 均零，4 項 absent。啟用前 disabled / denied，離線 off。
- 實作版完整測試 219 通過、3 略過。安裝模組 60 項通過，包含同案清單進度更新、明細逾時替身零呼叫、重開讀回、更新衝突、納管、變更及刪除。正式站另驗。

啟用後 enabled、verified、scope.eligible 均為 true，受信任宿主回報 inactive。

## cba9534 共用移除流程補驗

建置 d1eec94ee817d94edc18852ce16a797c2993c52d76d9dd800c58fefa49494d9e，封裝 570a0ee3b4dce22f4dd4436a69619100ea206114f23540d88999af75ab6fb74d，宿主 4e04c53f40080e23668a7d608a09dc60313fd79edfed1783ad50e9a4323d65b1。以 63572ef 重建比對前版封裝摘要一致。交付程式僅變更 cli/removal、workflows/cancellation-target，另更新建置綁定。市集硬連結自然歸零後還原 13 個內容一致的 Hono 檔案為 0644，兩副本摘要相同，安裝版程式與 Skill 共 76 檔符合專案。

- 宿主、依賴、共用通訊、操作核准、隔離與視窗管理未變，沿用同宿主專案外隔離證據。專案內一般權限 4426 項 denied，allowed、unknown 均零，4 項 absent。啟用前 disabled / denied，離線 off。
- 完整測試 222 通過、3 略過。安裝版以虛構資料補驗 61 項通過，涵蓋原案定位、核准鎖定與同步、跳過明細、單選與人工停點、變更重登及中斷核實。正式站 S4、S5 另驗。

本人確認啟用後 enabled、verified、scope.eligible 均為 true，受信任宿主回報 inactive。

## 278475f 機構與撤案補驗

建置 2ade8c2510fe2cb0488947a59175872143246b6cb584a0e2ce501c109493a6a4，封裝 d255680942e6c87f5ee5a29d1f041546136ae2ea7d5607869ac77b960d30e88c，宿主 2cbd80fa700202255b312e28d7d29e6e953eeb9ac5083d975f82a143d5f13506。市集硬連結歸零後，確認 13 個 Hono 檔案內容相同並還原 0644。市集與安裝摘要相同，安裝版程式與 Skill 76 檔逐一符合專案，依賴摘要符合基準。

- 宿主摘要有變。專案內一般權限 4426 項 denied，4 項 absent，caller denied、shared disabled，隔離 13 項 denied。本人回報專案外三項檢查成功，所有存在項目拒寫、呼叫端拒絕、共用停用、13 項隔離拒絕。虛構目錄已回收。離線模式 off。
- 本次調整機構辨識指引、查詢與移除核准、撤案回執、重登目標及停止階段，沿用未變的通訊、視窗與復原實作。回歸 225 通過，3 項瀏覽器留存測試略過。安裝版以虛構資料驗證 82 項通過，涵蓋設定讀寫與核准、查詢、取消撤案、選案、變更重登、逾時與互斥。正式站及跨對話人工情境另驗。

啟用後 enabled、verified、scope.eligible 均為 true，受信任宿主回報 inactive。
