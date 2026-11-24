# BBGU 專案摘要與索引

BBGU 協助支援人員用自然語言準備登錄、查詢、變更及註銷報備支援案件。Antigravity、OpenAI Plugin 和本機 CLI 共用工作流程。Agent 透過具名 MCP 工具取得必要資料，使用者在可見的專用 Chrome 完成身分驗證、核對與正式送件。

## 文件索引

- [架構](ARCHITECTURE.md) 提供整體架構圖、[目錄樹](ARCHITECTURE.md#repository-目錄樹)、資料流與人工交接。
- [設計](DESIGN.md) 記錄跨模組的技術選擇。
- [開發計畫](PLANS.md) 說明階段、依賴與各階段交付。
- [OpenSpec](openspec/README.md) 索引功能規格、驗收條件及工作清單。
- [安全](SECURITY.md) 說明資料存取、正式站啟用條件和敏感資料的驗收方式。正式站自動化採固定流程，宿主隔離以虛構資料驗證。

## 目錄索引

- [共用程式](src/) 包含 CLI、MCP、工作流程、瀏覽器與紀錄層。
- [Skills](skills/) 與 [平台設定](platforms/) 提供任務指引及平台封裝。
- [測試](tests/) 與 [情境評估](evals/cases.md) 提供開發驗證入口。
- `docs/` 用於使用者安裝與操作手冊。

當目錄的職責、入口或文件需要自己的摘要與索引時，可在該目錄新增 `AGENTS.md`，並由上一層索引連入。這項做法適用於 `openspec/` 以外的目錄；OpenSpec 的導覽入口是 [openspec/README.md](openspec/README.md)。
