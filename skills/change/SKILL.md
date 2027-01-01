---
name: change
description: >-
  使用者希望調整已登錄的班別或變更既有報備支援申請的日期、時間、機構或部分班次時使用。
---

# Modify and Re-Register an Application

## 1. Objective

核實原案移除後重登，保留未指定修改的班次。

## 2. Inputs

提供案件 localId、本人提供的 caseNumber 或 dates（from、to 皆為 YYYY-MM-DD）其中一項，可加 institutionCode。
勿把登錄啟動識別碼當成案件 localId。另核對新舊班次與其他機構資料。

## 3. Constraints

- 已核准案件禁止變更、撤銷、註銷或刪除。
- 變更進行中由同一工具負責移除與重登。缺少替換時段時，先釐清需求，不得改為整案撤案。
- 正式站只用具名 BBGU MCP 工具及本人核准表單。工具在同次登入核對平台，審核中查無才單查已核准。操作進行中由同一工具完成查核。
- accepted 只代表啟動。結果不明時禁止重送。

## 4. Workflow

1. 依第 6 節核對目標地點。變更前逐段核對重登全案。replacement 帶入目標地點的 name、code、city、district、kind（medical 或 other）及可得地址。保留時段沿用原案快照。班別依已選 locationId 查取，核對起訖後再移除原案。
2. `bbgu_removal_lookup` 提供本機原案定位。多筆由本人選定，操作前重新核對唯一原案及資格。
3. 說明原案全部時段都會被移除。說明重登需本人另行確認送件。核對新舊班次並取得本人確認後，呼叫 `bbgu_change`，傳原案條件與 `changes`。
   - 每項 `original` 包含 institutionCode、startAt、endAt（臺灣時間 YYYY-MM-DDTHH:mm）。
   - 每項 `replacement` 包含 code、name 及 times 內一組 startDate、endDate、startTime、endTime（YYYY-MM-DD、HHmm）。
   - 舊案缺少地點資料時，先由本人核對各段，使用 originalLocations 對應原時段與完整地點。
4. 收到 accepted 後保存 requestId。請本人在專用 Chrome 登入，核對「BBGU 全案時段」和平台案號，親自決定是否確認。
5. `bbgu_removal_result` 以 requestId 讀取本機操作回執。

## 5. Decision Rules

| 條件 | 行動 |
|---|---|
| needs_confirmation 含 candidates | 依定位工具指引等本人選案並核對進度 |
| located | 執行時帶入原條件與最新 localId、progress |
| 選後 not_found | 停下核對原案及條件 |
| 首次 not_found | 用本人提供的日期或案號，未知進度可省略 |
| 未送審／審核中 | 未送審刪除整筆申請，審核中申請撤案 |
| approved_locked | 停止並告知「該案件已核准，無法變更或刪除」 |
| started、ready_for_review | 仍在進行，等待本人操作 |
| deleted | 已核實刪除 |
| withdrawn | 已查到申請撤案 |
| removed_registration_pending | 原案已移除，重登待核對，切勿重做移除 |
| registration_preview | 請本人核對預覽，自行送件或保留草稿，依第 8 節追蹤結果 |
| needs_confirmation、pending_verification、逾時或中斷 | 操作結果尚未核實 |
| session_busy | 讀取並依[共用忙碌提示](../references/session-busy.md)回覆，含 message 缺漏時的固定範本 |
| session_recovery_required、needs_verification | 先核對原回執與專用視窗，勿重送 |
| not_applied、host_unverified、failed | 停止並回報工具狀態 |

## 6. Resources

收到機構名稱、簡稱、地址或 institution_conflict 時，先讀取並遵循[支援機構查找與確認](../references/institution-resolution.md)。

## 7. Verification

- [ ] 已定位原案或指出缺項，已核准案件未執行移除。
- [ ] 啟動前已向本人確認整案影響及涉及的機構。
- [ ] 已保留未指定修改的班次，分別查證移除與重登進度。
- [ ] 以原 requestId 查證，未將啟動或關窗視為成功。

## 8. Output and Handoff

原案移除與重登是兩項獨立結果。deleted 或 withdrawn 僅證明第一段完成。
出現重登預覽時詢問「送出申請後請回來告訴我。你有成功送出申請了嗎？」
本人明確回覆後，用結果的 launchId、group 1 呼叫 `bbgu_register_report`。已送出填 progress「審核中」，暫不送出填「未送審」。本人核准且收到 recorded 才回報已記錄。

共用模式下，確認完成後可保留視窗接續操作，全部完成後由本人關窗。
