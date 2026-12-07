# 私下安裝與診斷工作清單

## 1. 實作與驗收

- [ ] 1.1 第一個桌面客戶端驗收。macOS ChatGPT Desktop 私下載入首份 Skill 和 MCP，可由日曆候選走到人工確認。 驗證：先以無副作用工具驗 manifest、stdio 啟動與工具列表，隔離通過後再驗預覽交接。
  規格依據：[platform-packaging](specs/platform-packaging/spec.md)、[register](../add-register/specs/register/spec.md)
  前置工作：[register 1.6](../add-register/tasks.md)。預估範圍：platforms/openai/plugin.json、platforms/openai/mcp.json、scripts/package-openai.ts、tests/openai-package.spec.ts。

- [ ] 1.2 Setup 與 Doctor。兩系統可檢查相依、Chrome、MCP 與目錄權限；再次初始化保留原資料。 驗證：乾淨環境與不同工作目錄執行 npm run setup、npm run doctor。
  規格依據：[platform-packaging](specs/platform-packaging/spec.md)
  情境驗收：在缺正式執行相依的環境驗證 Setup 可補齊並重跑，Doctor 可明確診斷。
  前置工作：[portal-browser 1.2](../archive/2026-12-07-add-portal-browser/tasks.md)、[local-interfaces 1.1](../add-local-interfaces/tasks.md)、[local-interfaces 1.2](../add-local-interfaces/tasks.md)。預估範圍：scripts/setup.ts、scripts/doctor.ts、package.json、tests/setup.spec.ts。

- [ ] 1.3 雙套件私下打包。兩套件含同源四份 Skill 與 MCP、可定位資源；正式包排除開發錄製及敏感檔。 驗證：npm run package；驗 OpenAI Schema 與 agy plugin validate --strict。
  規格依據：[platform-packaging](specs/platform-packaging/spec.md)
  情境驗收：另實測 Antigravity 本機與私有 GitHub 來源安裝，記錄各入口可用性。
  前置工作：[platform-packaging 1.1](tasks.md)、[local-interfaces 1.4](../add-local-interfaces/tasks.md)、[platform-packaging 1.2](tasks.md)。預估範圍：platforms/antigravity/plugin.json、platforms/antigravity/mcp_config.json、scripts/package.ts、package.json、tests/package.spec.ts。

- [ ] 1.4 跨端交付驗收。記錄四客戶端 × 兩系統的安裝、重啟、診斷、權限與日曆能力；僅實測通過者列可用。 驗證：逐組記版本及結果；驗升級後 SQLite、日誌遮蔽、無敏感除錯產物。
  規格依據：[platform-packaging](specs/platform-packaging/spec.md)、[local-interfaces](../add-local-interfaces/specs/local-interfaces/spec.md)
  前置工作：[platform-packaging 1.3](tasks.md)。驗收紀錄保存在本 OpenSpec 變更，使用者安裝說明放在 `docs/installation.md`。

雲端封裝前檢查已涵蓋 OpenAI manifest 基本欄位、四份同源 Skill、從其他工作目錄啟動暫存 payload、排除敏感測試檔與重開 SQLite。正式 Setup／Doctor、兩套平台驗證與跨端安裝仍待驗。
