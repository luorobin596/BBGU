# Shared Skills

- [準備登錄](register/SKILL.md)涵蓋新申請、班表分組與常用設定。
- [查詢案件](case-query/SKILL.md)涵蓋本機比對、平台查證與候選納管。
- [變更案件](change/SKILL.md)處理既有班次調整，保留其餘班次。
- [撤案與註銷](cancel/SKILL.md)處理整案移除。

## On-Demand Resources

- 四個流程收到 session_busy 時依[共用忙碌提示](references/session-busy.md)回覆。

- 四個流程遇到機構名稱、簡稱或地址時，先讀[支援機構查找與確認](references/institution-resolution.md)。
- 登錄需要查詢或保存設定時，讀[機構與班別設定](register/references/institution-settings.md)。

## Maintenance Guidelines

以含 SKILL.md 的子目錄定義業務入口。檔頭 name 與目錄同名，description 只寫正向觸發條件。
本目錄的 Markdown 標題使用英文，內文及觸發描述使用繁體中文。
SKILL.md 的八個章節依序為 Objective、Inputs、Constraints、Workflow、Decision Rules、Resources、Verification、Output and Handoff。
核心判斷及人工停點留在主文件。共用細節放在 skills/references/，專屬細節放在各 Skill 的 references/。
累積容易誤判的案例後再增設範例文件。新增參考文件時同步更新[封裝清單](../scripts/package-preflight.mjs)與[測試](../tests/package-preflight.spec.ts)。

## Conversation Design

所有 Skill 正面描述業務目的、可用證據、操作能力及授權界線。Agent 結合最新意圖、前文與工具結果決定追問、工具組合及說明方式，只補問影響決策的缺項。Skill 的選用、切換和追問時機由 Agent 自主決定。情境與對話範例放在驗收文件。各 Skill 僅記載自身業務知識、工具契約、核准條件及必要的人工停點。
MCP 提供可區分的事實與不確定原因，程式驗證目標、證據效期、資格與寫入授權。跨任務驗收使用多種自然語句及上下文，檢查工具紀錄、事實正確性和副作用，允許等義回覆。
