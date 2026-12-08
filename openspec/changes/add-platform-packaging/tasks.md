# 私下安裝與診斷工作清單

## 1. 實作與驗收

- [x] 1.1 第一個桌面客戶端驗收。以 macOS Codex 本機模式及內建 **Ask for approval** 私下載入首份 Skill 和 MCP，從使用者提供的班表到人工預覽。先以虛構資料驗 manifest、stdio 啟動、工具列表、逐筆核准、讀回與第二次對話設定重用。沿用已通過 `add-local-interfaces` 1.1 的隔離配置驗正式站預覽。
  規格依據：[platform-packaging](specs/platform-packaging/spec.md)、[register](../../specs/register/spec.md)
  前置工作：[register 1.6](../archive/2026-12-08-add-register/tasks.md)、[local-interfaces 1.1](../add-local-interfaces/tasks.md#macos-codex-020-桌面實測)。正式站案例依 [Register 啟動交接](../add-register-portal-handoff/tasks.md) 驗兩項核准、立即保存及本機獨立持有預覽。預估範圍：platforms/openai/plugin.json、platforms/openai/mcp.json、scripts/package-openai.mjs、tests/openai-package.spec.ts。

  2026-12-07，使用者回報 Codex Cloud 在提交 `cddd9e0b0bb47b39e8b3ef857ce725dfe3828e58` 以虛構資料與替身頁面完成離線驗證。工具預覽與設定 7 項、封裝與核對 12 項全數通過。標準 MCP 入口對未驗宿主回傳 `host_unverified`。環境版本與測試結果見 [register 1.6](../archive/2026-12-08-add-register/tasks.md#1-實作與驗收)。

  同日以該提交的實作更新既有 `bbgu-safe-output-probe@bbgu-desktop-r1` 0.2.1 及其 Register 離線入口，沿用原虛構 SQLite。已核對原安裝位置包含同源 Register Skill，並用該安裝清單的 stdio 入口列出兩項 Register 工具及六項設定工具。本人將於未把 BBGU 專案加入可寫範圍的 macOS Codex 本機對話驗收。

  使用者回報首次文字設定、桌面本人逐筆核准、離線預覽交接及第二次對話重用皆通過。唯讀複查同一虛構 SQLite，兩筆預覽均無已送審紀錄。本輪結果詳見 [register 1.6](../archive/2026-12-08-add-register/tasks.md#1-實作與驗收)。專案外的 macOS Codex 本機 **Ask for approval** 配置已有 [local-interfaces 1.1 隔離驗收](../add-local-interfaces/tasks.md#macos-codex-020-桌面實測)，同一配置可沿用該結果。

  2026-12-09，使用者回報以 BBGU 0.1.1 通過 macOS Codex Desktop 正式站人工驗收，並由本人在專用 Chrome 完成送審。啟動回執與本機預覽事件的核對結果見 [Register 啟動交接 3.1](../add-register-portal-handoff/tasks.md#3-macos-codex-實機驗收)。

- [ ] 1.2 Setup 與 Doctor。兩系統可檢查相依、Chrome、MCP 與目錄權限；再次初始化保留原資料。 驗證：乾淨環境與不同工作目錄執行 npm run setup、npm run doctor。
  規格依據：[platform-packaging](specs/platform-packaging/spec.md)
  情境驗收：在缺正式執行相依的環境驗證 Setup 可補齊並重跑，Doctor 可明確診斷。
  前置工作：[portal-browser 1.2](../archive/2026-12-07-add-portal-browser/tasks.md)、[local-interfaces 1.1](../add-local-interfaces/tasks.md)、[local-interfaces 1.2](../add-local-interfaces/tasks.md)。預估範圍：scripts/setup.ts、scripts/doctor.ts、package.json、tests/setup.spec.ts。

- [ ] 1.3 雙套件私下打包。兩套件含同源四份 Skill 與 MCP、可定位資源；正式包排除開發錄製及敏感檔。 驗證：npm run package；驗 OpenAI Schema 與 agy plugin validate --strict。
  規格依據：[platform-packaging](specs/platform-packaging/spec.md)
  情境驗收：另實測 Antigravity 本機與私有 GitHub 來源安裝，記錄各入口可用性。
  前置工作：[platform-packaging 1.1](tasks.md)、[local-interfaces 1.4](../add-local-interfaces/tasks.md)、[platform-packaging 1.2](tasks.md)。預估範圍：platforms/antigravity/plugin.json、platforms/antigravity/mcp_config.json、scripts/package.ts、package.json、tests/package.spec.ts。

- [ ] 1.4 跨端交付驗收。記錄四客戶端 × 兩系統的安裝、重啟、診斷、權限與 BBGU 工具可用性；僅實測通過者列可用。 驗證：逐組記版本及結果；驗升級後 SQLite、日誌遮蔽、無敏感除錯產物。
  macOS ChatGPT Work 本機模式與 Windows 桌面 Codex 本機模式在本階段分別完成宿主隔離與桌面流程驗收。
  規格依據：[platform-packaging](specs/platform-packaging/spec.md)、[local-interfaces](../add-local-interfaces/specs/local-interfaces/spec.md)
  前置工作：[platform-packaging 1.3](tasks.md)。驗收紀錄保存在本 OpenSpec 變更，使用者安裝說明放在 `docs/installation.md`。

雲端封裝前檢查已涵蓋 OpenAI manifest 基本欄位、四份同源 Skill、從其他工作目錄啟動暫存 payload、排除敏感測試檔與重開 SQLite。正式 Setup／Doctor、兩套平台驗證與跨端安裝仍待驗。
