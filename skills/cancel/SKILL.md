---
name: cancel
description: >-
  使用者希望取消報備、先查再取消、刪除未送審的整筆報備支援申請，撤回審核中的整筆申請，或補記本人已在平台刪除的未送審案件時使用。
---

# Delete a Draft or Request Withdrawal

## 1. Objective

定位原案，確認整案移除範圍，查證刪除或申請撤案的結果。

## 2. Inputs

提供案件 localId、本人提供的 caseNumber 或 dates（from、to 皆為 YYYY-MM-DD）其中一項，可加 institutionCode。
勿把登錄啟動識別碼當成案件 localId。

## 3. Constraints

- 已核准案件禁止變更、撤銷、註銷或刪除。
- 只調整部分班次時轉交 change，保留其他班次。
- 正式站只用具名 BBGU MCP 工具及本人核准表單。工具在同次登入核對平台，審核中查無才單查已核准。勿另開查詢或使用通用瀏覽器。
- accepted 只代表啟動。結果不明時禁止重送。

## 4. Workflow

### Manual Deletion

本人已自行在平台刪除時，走本機補記流程，結束後即停止。

1. 尚未收到 manual_deletion_check 時，依 [Case Query 的查無核對](../case-query/SKILL.md#manual-deletion-check)查證並詢問本人。缺案號、查詢未完整或仍有平台紀錄時保留原案。
2. 本人明確確認已自行刪除後，僅以原 caseNumber、manualDeletionId、confirmedManualDeletion=true 呼叫 `bbgu_cancel`，請本人另行核准本機補記。識別碼僅供工具使用，同一連線十分鐘內有效，新查詢會使舊證據失效。
3. 僅 manual_deletion_recorded 時回覆案號、已刪除及原案歷史已保留。拒絕或中斷即停止，needs_verification 時先詢問是否重新核對。重新登錄另依本人要求正常查重。

### Portal Removal

1. 遇到機構名稱、簡稱或地址，先依第 6 節查找。取得本人明確確認前停止並等待回覆，不呼叫後續業務工具。
2. 本人要求刪除或撤案時，以 `bbgu_removal_lookup` 在本機定位原案。本人選定後沿用刪除或撤案意圖，重新定位唯一案件並核對資格。本人限定只查本機時，回報定位結果後停止。依第 5 節處理定位結果。
3. 說明原案全部時段都會被移除。取得本人確認要移除整案後，呼叫 `bbgu_cancel` 並傳入原案條件。
4. 收到 accepted 後保存 requestId。請本人在專用 Chrome 登入，核對「BBGU 全案時段」和平台案號，親自決定是否確認。
5. 請本人保留視窗並回到對話告知結果。本人回覆後用原 requestId 呼叫 `bbgu_removal_result`。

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
| needs_confirmation、pending_verification、逾時或中斷 | 停下請本人核對，不能推定成功 |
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
