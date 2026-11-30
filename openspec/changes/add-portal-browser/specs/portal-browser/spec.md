## Purpose

讓支援人員以獨立的 Chrome Profile 操作本機報備流程，在可見視窗自行完成身分驗證與預覽核對。本能力亦規範頁面狀態異常時的停止條件，以及錄製副本的人工交付邊界。

## ADDED Requirements

### Requirement: 專用 Chrome 工作階段

BBGU SHALL 由本機 CLI 啟動可見的 Chrome，使用位於專案外的獨立持久化 Profile。同一個 Profile 同時只允許一個 BBGU 工作階段使用，正常關閉後可再次啟動。

#### Scenario: 從 CLI 開啟空白專用視窗

- **WHEN** 本機安裝了 Chrome、專用 Profile 未被使用，本人透過 CLI 啟動空白工作階段
- **THEN** 開啟可見的空白 Chrome 視窗，使用 BBGU 的專用 Profile，且留在空白頁供本人操作

#### Scenario: 專用 Profile 已被使用

- **GIVEN** 第一個 BBGU 工作階段已開啟並佔用專用 Profile
- **WHEN** 第二個 CLI 程序嘗試使用同一個 Profile 啟動工作階段
- **THEN** 第二次啟動回報 Profile 已被使用，第一個視窗維持開啟且可操作
- **AND** 同一個 Profile 仍只由第一個工作階段使用

#### Scenario: 正常關閉後重新啟動

- **GIVEN** 本人已正常關閉使用專用 Profile 的 Chrome 工作階段
- **WHEN** 本人再次由 CLI 啟動空白工作階段
- **THEN** 新的可見空白 Chrome 視窗使用同一個專用 Profile 啟動

### Requirement: 人工登入與固定交接

BBGU SHALL 交由本人在專用 Chrome 完成登入、OTP 或其他身分驗證，確認回到預期頁面後才繼續業務操作。到達預覽後，BBGU SHALL 保留同一視窗供本人覆核與送件。

#### Scenario: 等待本人完成身分驗證

- **WHEN** 專用 Chrome 顯示登入或身分驗證頁面
- **THEN** BBGU 暫停業務操作，表單填寫與點擊均由本人控制
- **AND** 四種工作流均從正式首頁選「報備支援線上申請」及「醫事人員」。依錄製選取「健保卡登入(無卡)」後即停止點擊與輸入，由本人完成驗證。正式站出現「登錄」「變更」「註銷」「案件查詢」任一同名可見連結或按鈕，表示已登入；自動等待本步驟所需入口可見且唯一後接手。逾時或離開正式站時停止

#### Scenario: 交回預覽

- **WHEN** 已回報 ready_for_review
- **THEN** 同一視窗仍可返回編輯、補備註及親自送件

### Requirement: 受控頁面與錯誤

BBGU SHALL 依可辨識頁面與步驟確認結果，未知狀態安全停止。

#### Scenario: 導覽位置異常

- **WHEN** 頁面結構不符或 locator 逾時
- **THEN** 停止操作並回傳經遮蔽的原因與步驟，原始畫面及憑證留在本機

### Requirement: Codegen 交付

供 BBGU 開發使用的 Codegen 副本 MUST 由本人主動交付，並事先完成逐行審查與去識別化。原始錄製由本人在專案外保管。

#### Scenario: 錄製第一個案例

- **WHEN** 本人完成登入後開始錄製首份登錄案例
- **THEN** 錄製涵蓋單筆申請中加入一個機構及其支援時段的操作順序，並在送審前的預覽頁停止

#### Scenario: 審查並交付首份副本

- **GIVEN** 本人已在專案外保管原始錄製，並逐行檢查副本的表單值、定位文字、網址及參數與本機路徑
- **WHEN** 本人交付首份去識別化副本
- **THEN** 副本保留辨識頁面所需的固定介面文字與錄製操作順序，並已移除私人值、登入與送審動作

### Requirement: 正式環境資料最小化

BBGU SHALL 預設停用截圖、Trace、HAR 與含敏感內容的除錯日誌。

#### Scenario: 正式流程失敗

- **WHEN** 正式流程失敗
- **THEN** 診斷輸出只含步驟與原因代碼，且產物中無截圖、Trace、HAR 或含敏感內容的除錯日誌
