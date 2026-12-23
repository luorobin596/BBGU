---
name: cancel
description: >-
  使用者希望處理報備支援整案刪除、申請撤案及本機刪除紀錄補記時使用。
---

# Delete a Draft or Request Withdrawal

## 1. Objective

定位原案，確認整案移除範圍，查證刪除或申請撤案的結果。

## 2. Inputs

提供案件 localId、本人提供的 caseNumber 或 dates（from、to 皆為 YYYY-MM-DD）其中一項，可加 institutionCode。
勿把登錄啟動識別碼當成案件 localId。

## 3. Constraints

- 已核准案件禁止變更、撤銷、註銷或刪除。
- 刪除與撤案的單位是整筆申請，涵蓋案號下全部班次。
- 正式站只用具名 BBGU MCP 工具及本人核准表單。工具在同次登入核對平台，審核中查無才單查已核准。操作進行中由同一工具完成查核。
- accepted 只代表啟動。結果不明時禁止重送。

## 4. Workflow

### Local Record Correction

`bbgu_cancel` 的本機補記只更新原案、保留歷史並解除該案防重。必要條件為同案完整查無證據、有效的操作關聯或本人確認自行刪除，以及獨立的本機寫入核准。證據限同一連線十分鐘內使用，新查詢會取代舊證據。
deletion_unverified 表示原操作已交接但結果未核實。deletion_verified 與 manual_deletion_recorded 表示補記完成。

### Portal Removal

1. 遇到機構名稱、簡稱或地址，先依第 6 節查找。取得本人明確確認前停止並等待回覆，不呼叫後續業務工具。
2. `bbgu_removal_lookup` 提供本機原案定位。多筆由本人選定，操作前重新核對唯一原案及資格。
3. 說明原案全部時段都會被移除。取得本人確認要移除整案後，呼叫 `bbgu_cancel` 並傳入原案條件。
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
| needs_confirmation、pending_verification、逾時或中斷 | 操作結果尚未核實 |
| session_busy | 讀取並依[共用忙碌提示](../references/session-busy.md)回覆，含 message 缺漏時的固定範本 |
| session_recovery_required、needs_verification | 先核對原回執與專用視窗，勿重送 |
| not_applied、host_unverified、failed | 停止並回報工具狀態 |

## 6. Resources

收到機構名稱、簡稱、地址或 institution_conflict 時，先讀取並遵循[支援機構查找與確認](../references/institution-resolution.md)。

## 7. Verification

- [ ] 已定位原案或指出缺項，已核准案件未執行移除。
- [ ] 啟動前已向本人確認整案影響及涉及的機構。
- [ ] 已確認本人要移除全部時段。
- [ ] 以原 requestId 查證，未將啟動或關窗視為成功。

## 8. Output and Handoff

回報目標案件、受影響時段、已查證的結果與尚待本人核對的事項。申請撤案後勿推定已獲核准。

共用模式下，確認完成後可保留視窗接續操作，全部完成後由本人關窗。
