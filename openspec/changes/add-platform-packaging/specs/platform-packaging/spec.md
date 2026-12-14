## Purpose

Antigravity CLI、Antigravity App、Codex CLI、ChatGPT Desktop 共用同源四份 Skills、MCP 與工作流程。本能力規範支援人員本人使用本機報備工具時可觀察的結果，並定義各入口共同遵循的資料處理與人工核對界線。

## ADDED Requirements

### Requirement: 私下安裝與共用實作

BBGU SHALL Antigravity CLI、Antigravity App、Codex CLI、ChatGPT Desktop 共用同源四份 Skills、MCP 與工作流程。

#### Scenario: 乾淨環境安裝

- **WHEN** 在 macOS 或 Windows 私下安裝並重啟客戶端
- **THEN** 可列出受控工具與執行診斷，按客戶端與 OS 留存實測狀態

### Requirement: 明確初始化與診斷

BBGU SHALL 以明確 Setup 補齊相依、建立 Profile；Doctor 可獨立診斷環境。

> **待決策｜是否隨 BBGU 封裝 Node.js 執行環境**
>
> 後續封裝階段再決定 CLI 與 MCP 要沿用本機安裝的 Node.js，或共用隨 BBGU 發佈的 Node.js 執行環境。兩種方案均保留，尚未列為交付要求。
>
> 評估時比較首次安裝步驟、外部 Node.js 升級或移除對啟動路徑的影響、各作業系統與 CPU 架構的套件大小及維護成本。另需釐清安全更新由誰提供，以及 Node.js 版本、路徑或執行檔摘要改變時，哪些相容性與權限檢查需要重做。

#### Scenario: 再次 Setup

- **WHEN** 使用者重新初始化或更新套件
- **THEN** 原有案件可讀；Doctor 可辨識 Node、Chrome、依賴、MCP、設定及目錄權限問題且不觸發申報

### Requirement: 首次桌面驗收

BBGU SHALL 先在 macOS ChatGPT Desktop 的 Codex 本機模式，以內建 **Ask for approval** 驗收從使用者提供班表、確認與保存設定到人工預覽的流程，並驗證跨對話設定重用。各配置須依 [本機介面規格](../../../add-local-interfaces/specs/local-interfaces/spec.md) 通過有效隔離，才可驗收 Agent 正式站流程。

#### Scenario: 最終跨端交付

- **WHEN** 進入最後一階段的跨端交付驗收
- **THEN** 各自驗收 macOS ChatGPT Work 本機模式與 Windows 桌面 Codex 本機模式，並記錄各配置的結果。

#### Scenario: 驗收私下安裝或切換執行目錄

- **WHEN** 驗收私下安裝或切換執行目錄
- **THEN** 以套件根目錄定位程式；固定的 SQLite 與獨立 Profile 在升級後仍可使用。

### Requirement: 一次初始化

BBGU SHALL 提供明確的 Setup 入口檢查並補齊正式執行相依，不依賴安裝時自動執行 npm install 或 Shell。

#### Scenario: 首次啟用

- **WHEN** 使用者已完成私下安裝
- **THEN** Setup 檢查環境並建立獨立 Profile，經本人登入與無申報作用診斷後可使用。
