import { querySummaryLines } from "./query-summary.js";
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { openSession, ProfileInUseError } from "../browser/session.js";
import { openSection, sections, type Section } from "../browser/portal.js";
import { prepareRegister, validateVisits, type Visit } from "../browser/register.js";

import { inspectQueryPage, validateListQuery, type ListQuery } from "../browser/query.js";

const usage = "BBGU\nUsage: bbgu session\n       bbgu portal <register|change|cancel|case-query>\n       bbgu register --input <confirmed-visits.json>\n       bbgu case-query --input <query.json>";
async function readInput(path: string) {
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (error) {
    throw Error((error as NodeJS.ErrnoException).code === "ENOENT" ? "input_missing" : "input_unreadable");
  }
  try {
    return JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    throw Error("invalid_json");
  }
}

const diagnostics = new Map(Object.entries({
  input_missing: "找不到 --input 指定的檔案，請使用已存在的 JSON 檔案路徑。",
  input_unreadable: "無法讀取 --input 指定的檔案，請檢查檔案類型與讀取權限。",
  invalid_json: "輸入檔的 JSON 語法錯誤，請檢查雙引號與逗號。",
  invalid_query: "查詢欄位格式錯誤，請比對 examples/case-query.json 的 category、progress 與欄位格式。",
  missing_query_key: "請在查詢檔中提供 caseNumber 或 dates。",
  invalid_dates: "請提供有效的 dates.from 與 dates.to，格式為 YYYY-MM-DD。",
  portal_date_limit: "支援日期須自 2023-08-02 起，起日須早於或等於迄日，區間最多兩年。",
  debug_enabled: "已啟用 DEBUG 或 PWDEBUG，請關閉這些除錯設定後再執行。",
  invalid_visits: "登錄檔內的機構或支援時段格式錯誤。",
}));

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { help: { type: "boolean", short: "h" }, input: { type: "string" } },
  });
  if (!positionals.length || values.help) {
    console.log(usage);
    return;
  }
  let section: Section | undefined;
  let query: ListQuery | undefined;
  let visits: Visit[] | undefined;
  if (positionals.length === 2 && positionals[0] === "portal" && Object.hasOwn(sections, positionals[1]) && !values.input) {
    section = positionals[1] as Section;
  } else if (positionals.length === 1 && positionals[0] === "register" && values.input) {
    section = "register";
    const input: Visit[] = await readInput(values.input);
    try { validateVisits(input); } catch { throw Error("invalid_visits"); }
    visits = input;
  } else if (positionals.length === 1 && positionals[0] === "case-query" && values.input) {
    const input: ListQuery = await readInput(values.input);
    validateListQuery(input);
    query = input;
    section = "case-query";
  } else if (positionals.length !== 1 || positionals[0] !== "session" || values.input) {
    throw Error("usage");
  }

  const context = await openSession();
  const closed = context.waitForEvent("close", { timeout: 0 }).catch(() => {});
  const page = context.pages()[0] ?? await context.newPage();
  page.setDefaultTimeout(15_000);
  let step = "準備專用視窗";
  const report = (next: string) => {
    step = next;
    console.error("目前步驟：" + step);
  };
  try {
    if (section) await openSection(page, section, undefined, report);
    else await page.goto("about:blank");
    if (query) {
      const other = query.progress.filter(s => s !== "未送審");
      const groups = query.progress.includes("未送審") && other.length ? [["未送審"], other] : [query.progress];
      let downloaded = false;
      for (const [index, progress] of groups.entries()) {
        if (index) await openSection(page, "case-query", undefined, report);
        report("填寫案件查詢表單與讀取結果");
        const result = await inspectQueryPage(page, { ...query, progress,
          printCaseNumber: downloaded ? undefined : query.printCaseNumber }, undefined, next => { step = next; });
        downloaded ||= result.downloaded;
        console.log(`本頁已讀取 ${result.cases.length} 筆，平台共 ${result.total} 筆。`);
        for (const line of querySummaryLines(result.cases)) console.log(line);
      }
      if (query.printCaseNumber) console.log(downloaded ? "列印檔已儲存至下載資料夾內的 BBGU 子目錄。" : "已讀取的結果中找不到唯一列印目標。");
    }
    if (visits) {
      report("準備單筆登錄至預覽");
      console.log(await prepareRegister(page, visits, next => { step = next; }));
    }
  } catch (error) {
    const reason = error instanceof Error && error.message === "ambiguous_clinic_codes"
      ? "搜尋結果包含不同機構代碼，請在該筆輸入的 code 欄填入正確機構代碼" : error instanceof Error && ["date_selection_mismatch", "time_selection_mismatch"].includes(error.message)
      ? "無法確認表單起訖與 --input 檔案一致" : error instanceof Error && error.name === "TimeoutError" ? "等待頁面或控制項逾時" :
      error instanceof Error && error.message.includes("strict mode violation") ? "符合的控制項不唯一" :
      error instanceof Error && error.message === "unexpected_origin" ? "網頁已離開預期的正式站" : "頁面操作未完成";
    console.error(`流程已停止於「${step}」：${reason}。請在專用 Chrome 核對目前畫面。`);
    process.exitCode = 1;
  }
  await closed;
}

main().catch((error: unknown) => {
  if (error instanceof Error && error.message === "usage") {
    console.error(usage);
    process.exitCode = 2;
  } else if (error instanceof ProfileInUseError) {
    console.error("專用 Chrome Profile 已被使用。");
    process.exitCode = 1;
  } else {
    if (error instanceof Error && "code" in error && String(error.code).startsWith("ERR_PARSE_ARGS")) {
      console.error(usage);
      process.exitCode = 2;
      return;
    }
    console.error(diagnostics.get(error instanceof Error ? error.message : "") ??
      "無法啟動專用 Chrome 工作階段，請確認已安裝 Google Chrome，且專用 Profile 目錄可供寫入。");
    process.exitCode = 1;
  }
});
