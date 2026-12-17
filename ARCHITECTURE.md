# BBGU 架構

BBGU 採單一 Node.js／TypeScript 專案。Antigravity 和 OpenAI 各有打包設定，共用 Skills、MCP Server 與業務工作流程。

## 整體架構圖

圖中實線表示執行時的呼叫、資料流或人工操作，虛線表示打包、初始化、診斷或驗證關係。

```mermaid
flowchart TB
    User["使用者"]
    Portal["政府行政平台"]
    Calendar["Google 日曆<br/>選用、本人授權"]

    subgraph Hosts["Agent 客戶端"]
        Antigravity["Antigravity CLI／App"]
        OpenAI["Codex CLI／桌面中的 Codex／ChatGPT Desktop"]
        Skills["共用 Skills<br/>登錄、查詢、變更、註銷"]
        Approval["桌面對話中的 MCP 核准表單"]
        Antigravity --> Skills
        OpenAI --> Skills
    end

    subgraph Machine["使用者電腦 · macOS／Windows"]
        MCP["本機 stdio MCP<br/>具名工具"]
        Writer["BBGU 一次性寫入 CLI"]
        CLI["本機 CLI"]
        Workflow["共用 Workflow<br/>業務規則、查重、人工停點、結果核對"]
        Browser["Playwright<br/>工作階段、定位、頁面驗證"]
        Records["紀錄層 · src/records"]
        Chrome["可見的專用 Chrome"]
        Session["非持久化 Chrome 工作階段"]
        Setup["Setup／Doctor"]

        subgraph Data["BBGU 固定的 OS 使用者資料目錄"]
            SQLite[("SQLite<br/>案件、執行紀錄、機構設定")]
        end

        MCP --> Workflow
        MCP -->|"本人核准的指定設定變更"| Writer --> Records
        CLI --> Workflow
        Workflow --> Browser --> Chrome
        Workflow --> Records
        Records <-->|"內部讀寫"| SQLite
        Chrome -->|"當次登入與核對"| Session
        Setup -.->|"啟動與環境檢查"| MCP
        Setup -.->|"初始化資料目錄並檢查權限"| Data
    end

    subgraph Repo["BBGU 原始碼與交付"]
        Specs["OpenSpec<br/>功能規格與驗收條件"]
        Tests["Playwright Test／情境評估<br/>離線測試與宿主驗收"]
        Packaging["平台 Manifest ＋打包腳本<br/>共用 Skills 與編譯後的執行程式"]
        GoogleBundle["Antigravity 安裝包"]
        OpenAIBundle["OpenAI 安裝包"]
        Specs -.->|"驗收依據"| Tests
        Packaging -.-> GoogleBundle
        Packaging -.-> OpenAIBundle
    end

    User -->|"自然語言指令"| Hosts
    Calendar -->|"已授權的候選行程"| Hosts
    User -->|"直接執行"| CLI
    User -->|"登入、預覽審核、親自送件"| Chrome
    Skills -->|"具名業務工具"| MCP
    MCP -->|"必要欄位與流程狀態"| Hosts
    MCP <-->|"當次請求與核准結果"| Approval
    User -->|"核對及逐筆核准"| Approval
    SQLite -->|"指定桌面本機模式唯讀"| OpenAI
    Chrome <-->|"網站互動"| Portal
    GoogleBundle -.->|"安裝"| Antigravity
    OpenAIBundle -.->|"安裝"| OpenAI
    Tests -.->|"規則與復原"| Workflow
    Tests -.->|"工具契約、輸出與宿主隔離"| MCP
```

MCP 工具契約限制回傳欄位，Agent 只能在本人明示確認後，以具名 MCP 工具更新 SQLite。唯讀例外適用於 macOS 與 Windows 的桌面 Codex 本機模式，以及 macOS 的 ChatGPT Work 本機模式。只有通過 SQLite 寫入限制與瀏覽資料隔離驗收的配置可以啟用 Agent 的正式站流程。BBGU 的瀏覽器自動化由本機工作流程執行，使用者在同一 Chrome 視窗接手。

## Repository 目錄樹

以下列出主要路徑及其用途。部分目錄已預留，實作進度見 [開發計畫](PLANS.md)。

```text
BBGU/
├── AGENTS.md                  # 專案摘要與索引
├── ARCHITECTURE.md            # 整體架構圖與目錄樹
├── DESIGN.md                  # 共用技術決策
├── PLANS.md                   # 開發階段與交付計畫
├── SECURITY.md                # 資料邊界與宿主隔離驗收
├── docs/                      # 使用者安裝與操作手冊（預留）
├── openspec/
│   ├── README.md              # 規格入口
│   ├── specs/                 # 基準規格
│   └── changes/               # 各變更的提案、設計、規格與任務
├── src/
│   ├── cli/                   # 本機 CLI 入口
│   ├── mcp/                   # stdio MCP、工具驗證與輸出限制
│   ├── workflows/             # 業務規則、查重、人工交接與結果核對
│   ├── browser/               # Chrome 工作階段、頁面定位與驗證
│   └── records/               # SQLite、交易、案件及設定資料
├── skills/
│   ├── references/            # 四個 Skill 共用的機構查找與確認
│   ├── register/              # 登錄與班表分組
│   │   └── references/        # 機構與班別設定
│   ├── case-query/            # 案件查詢
│   ├── change/                # 變更
│   └── cancel/                # 撤案與註銷
├── platforms/
│   ├── antigravity/           # Antigravity 封裝設定
│   └── openai/                # OpenAI 封裝設定
├── scripts/                   # Setup、Doctor 與打包（預留）
├── tests/                     # 程式行為測試
└── evals/                     # Agent 任務情境與評估
```

## 人工交接與資料位置

本人登入或完成身分驗證後，Workflow 確認頁面狀態才繼續。遇到未知狀態時停止。到達預覽時，MCP 回傳 `ready_for_review` 與本機執行識別碼。本人操作最後一步，Workflow 查到正式結果後才記為已送審。中斷或無法核對時保留待確認，重試前再查核。

程式與共用資源從套件根目錄載入。CLI 和 MCP 依 OS 解析固定的使用者資料目錄。套件升級沿用 SQLite 的位置。專用 Chrome 每次由空白工作階段啟動，使用者核對後自行關窗。詳見 [設計](DESIGN.md) 和 [安全](SECURITY.md)。

上圖呈現目標架構。目前已建立 CLI 骨架、編譯及測試環境。各功能的實作進度見 [開發計畫](PLANS.md) 和 [OpenSpec](openspec/README.md)。模組責任、依賴方向或資料邊界有變更時，同步更新本文件及架構圖。
