## Purpose

用可見的專用 Chrome，由本人完成身分驗證與預覽後編輯。本能力規範支援人員本人使用本機報備工具時可觀察的結果，並定義各入口共同遵循的資料處理與人工核對界線。

## ADDED Requirements

### Requirement: 人工登入與固定交接

BBGU SHALL 用可見的專用 Chrome，由本人完成身分驗證與預覽後編輯。

#### Scenario: 交回預覽

- **WHEN** 已回報 ready_for_review
- **THEN** 同一視窗仍可編輯、補附件與備註及親自送件

### Requirement: 受控頁面與錯誤

BBGU SHALL 依可辨識頁面與步驟確認結果，未知狀態安全停止。

#### Scenario: 導覽位置異常

- **WHEN** 頁面結構不符或 locator 逾時
- **THEN** 停止操作並回傳經遮蔽的原因與步驟，原始畫面及憑證留在本機

### Requirement: Codegen 交付

BBGU SHALL 只接收本人主動提供且已人工審查、去識別化的副本。

#### Scenario: 錄製第一個案例

- **WHEN** 本人完成登入後開始錄製單筆申請並到達預覽
- **THEN** 本人停止錄製並在專案外審查表單值、定位文字及 URL，原始檔由本人保管

### Requirement: 正式環境資料最小化

BBGU SHALL 預設停用截圖、Trace、HAR 與含敏感內容的除錯日誌。

#### Scenario: 正式流程失敗

- **WHEN** 正式流程失敗
- **THEN** 輸出限步驟與原因代碼；同一 Profile 只允許一個執行者。

### Requirement: 登入與錄製的資料邊界

BBGU SHALL 本人自行登入或完成 OTP，系統只在確認已回到預期頁面後繼續。

#### Scenario: 準備分享首份錄製

- **WHEN** 本人從空白頁關閉錄製並完成登入，於預覽停止錄製
- **THEN** 本人保管原檔，審查定位文字、表單值、網址及本機路徑；僅主動分享已排除私人值與登入動作的副本。
