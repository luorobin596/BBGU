# 共用 Chrome 工作階段工作清單

## 1. 實作與驗收

- [x] 1.1 建立 TypeScript 核心建置（原任務 1）。乾淨安裝後可編譯 strict TS、執行 Playwright Test。 驗證：npm ci、npm run build、npm test。
  規格依據：[共用架構](design.md)
  前置工作：無。預估範圍：package.json、package-lock.json、tsconfig.json、src/cli/index.ts、playwright.config.ts、tests/build.spec.ts。

- [ ] 1.2 啟動專用可見 Chrome（原任務 2）。CLI 能開空白專用視窗；重複開啟同一 Profile 受阻，關閉後可再啟動。 驗證：離線 session 測試及手動啟閉空白 Chrome。
  規格依據：[portal-browser](specs/portal-browser/spec.md)
  前置工作：[portal-browser 1.1](tasks.md)。預估範圍：src/browser/session.ts、src/cli/index.ts、tests/session.spec.ts。
