#!/usr/bin/env node
import { querySummaryLines } from "./query-summary.js";
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { openSession, SessionInUseError } from "../browser/session.js";
import { createPortalNavigator, openSection, sections, type Section } from "../browser/portal.js";
import { registrationReporter } from "./register.js";
import { checkRegistrationWithSessionInUse, runRegisterCommand } from "../workflows/register-command.js";
import { CaseStore } from "../records/store.js";
import { refreshCaseListProgress } from "../workflows/case-query.js";
import { recordLocalRegistration } from "../workflows/reconcile.js";
import { parseRegistration, parseSubmittedIntervals } from "../workflows/register.js";

import { inspectQueryPage, validateListQuery, type ListQuery } from "../browser/query.js";

const usage = "BBGU\nUsage: bbgu session\n       bbgu portal <register|change|cancel|case-query>\n       bbgu register --input <confirmed-visits.json>\n       bbgu register-reconcile --id <local-id> [--case-number <portal-case-number>]\n       bbgu register-reconcile --id <local-id> --case-number <portal-case-number> --progress <status> --submitted-date <YYYY-MM-DD> --input <submitted-visits.json>\n       bbgu case-query --input <query.json>";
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
  case_download_unsupported: "案件查詢已移除下載功能，請從輸入檔移除 printCaseNumber。",
  missing_query_key: "請在查詢檔中提供 caseNumber 或 dates。",
  invalid_dates: "請提供有效的 dates.from 與 dates.to，格式為 YYYY-MM-DD。",
  portal_date_limit: "支援日期須自 2023-08-02 起，起日須早於或等於迄日，區間最多兩年。",
  debug_enabled: "已啟用 DEBUG 或 PWDEBUG，請關閉這些除錯設定後再執行。",
  invalid_visits: "登錄檔內的機構或支援時段格式錯誤。",
  invalid_interval: "請提供有效且結束晚於開始的完整起訖。",
  unsupported_register_mode: "本版只支援「持續」。請提供已確認的逐筆連續起訖。",
  unsupported_attachment: "本版登錄的附件欄位留白。請移除附件要求。",
  unknown_shift: "找不到唯一的本機班別設定。請核對機構與班別，或明確提供完整起訖。",
  shift_time_conflict: "指定起訖與本機班別不同。請確認本次時段後填寫完整起訖。",
  ambiguous_clinic_codes: "搜尋結果包含不同機構代碼，請在該筆輸入的 code 欄填入正確機構代碼。",
  unknown_registration: "找不到指定的本機登錄紀錄。",
  missing_submitted_case_number: "補記送審時段時，請同時提供 --case-number 指定平台案號。",
  missing_submitted_metadata: "補記送審時段時，請提供 --progress 與 --submitted-date。",
  invalid_submitted_progress: "請提供你已在平台核對的案件進度，例如「審核中」。",
  invalid_submitted_date: "請提供本案的送審日期，格式為 YYYY-MM-DD。",
  invalid_submitted_visits: "送審紀錄的 --input 請填入一筆申請，並逐班提供機構代碼及完整起訖。",
  case_identity_conflict: "提供的案號、送審日期或實際起訖與既有本機紀錄不符。",
  local_submission_write_failed: "無法補記本機送審紀錄，請檢查 SQLite 資料目錄。",
  case_progress_sync_failed: "已取得查詢結果，但無法更新 SQLite 的案件進度",
  portal_login_required: "平台要求重新登入，已停止本次導覽",
  portal_menu_unavailable: "找不到可沿用的已登入案件入口",
}));

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { help: { type: "boolean", short: "h" }, input: { type: "string" },
      id: { type: "string" }, "case-number": { type: "string" }, progress: { type: "string" },
      "submitted-date": { type: "string" } },
  });
  if (!positionals.length || values.help) {
    console.log(usage);
    return;
  }
  let section: Section | undefined;
  let query: ListQuery | undefined;
  let registration: Parameters<typeof runRegisterCommand>[2] | undefined;
  if (positionals.length === 1 && positionals[0] === "register-reconcile" &&
      values.id?.trim() && (values["case-number"] === undefined || values["case-number"].trim())) {
    const localId = values.id.trim();
    const caseNumber = values["case-number"]?.trim();
    if (values.input !== undefined) {
      const progress = values.progress?.trim();
      const submittedDate = values["submitted-date"]?.trim();
      if (!caseNumber) throw Error("missing_submitted_case_number");
      if (!progress || !submittedDate) throw Error("missing_submitted_metadata");
      const actual = parseSubmittedIntervals(await readInput(values.input));
      let store: CaseStore | undefined;
      try {
        store = new CaseStore();
        recordLocalRegistration(store, localId, { caseNumber, progress, submittedDate, actual });
        console.log(`submitted｜${localId}`);
      } catch (error) {
        if (error instanceof Error && diagnostics.has(error.message)) throw error;
        throw Error("local_submission_write_failed");
      } finally {
        store?.close();
      }
      return;
    }
    if (values.progress !== undefined || values["submitted-date"] !== undefined) throw Error("usage");
    registration = { localId, caseNumber };
  } else if (values.id !== undefined || values["case-number"] !== undefined ||
      values.progress !== undefined || values["submitted-date"] !== undefined) {
    throw Error("usage");
  } else if (positionals.length === 2 && positionals[0] === "portal" && Object.hasOwn(sections, positionals[1]) && !values.input) {
    section = positionals[1] as Section;
  } else if (positionals.length === 1 && positionals[0] === "register" && values.input) {
    registration = { input: parseRegistration(await readInput(values.input)) };
  } else if (positionals.length === 1 && positionals[0] === "case-query" && values.input) {
    const input: ListQuery = await readInput(values.input);
    validateListQuery(input);
    query = input;
    section = "case-query";
  } else if (positionals.length !== 1 || positionals[0] !== "session" || values.input) {
    throw Error("usage");
  }

  const { context, close, closed } = await openSession().catch(async error => {
    if (registration && error instanceof SessionInUseError) {
      let store: CaseStore | undefined;
      try {
        store = new CaseStore();
        const existing = await checkRegistrationWithSessionInUse(store, registration);
        for (const result of existing) console.log(`${result.status}｜${result.localId}`);
      } catch {
        // A locked browser cannot supply any missing registration evidence.
      } finally {
        store?.close();
      }
    }
    throw error;
  });
  let step = "準備專用視窗";
  const report = (next: string) => {
    if (step === next) return;
    step = next;
    console.error("目前步驟：" + step);
  };
  const failed = (error: unknown, at: string) => {
    const reason = error instanceof Error && error.message === "ambiguous_clinic_codes"
      ? "搜尋結果包含不同機構代碼，請在該筆輸入的 code 欄填入正確機構代碼" : error instanceof Error && ["date_selection_mismatch", "time_selection_mismatch"].includes(error.message)
      ? "無法確認表單起訖與 --input 檔案一致" : error instanceof Error && error.name === "TimeoutError" ? "等待頁面或控制項逾時" :
      error instanceof Error && error.message.includes("strict mode violation") ? "符合的控制項不唯一" :
      error instanceof Error && error.message === "unexpected_origin" ? "網頁已離開預期的正式站" :
      diagnostics.get(error instanceof Error ? error.message : "") ?? "頁面操作未完成";
    console.error(`流程已停止於「${at}」：${reason}。請在專用 Chrome 核對目前畫面。`);
    process.exitCode = 1;
  };
  if (registration) {
    let store: CaseStore | undefined;
    try {
      store = new CaseStore();
      await runRegisterCommand(context, store, registration, report, failed, registrationReporter());
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      if (code !== "register_lookup_failed") {
        const message = diagnostics.get(code);
        if (message) {
          console.error(message);
          process.exitCode = 1;
          await close().catch(() => {});
        } else failed(error, step);
      }
    } finally {
      store?.close();
    }
    await closed;
    return;
  }
  const page = context.pages()[0] ?? await context.newPage();
  page.setDefaultTimeout(15_000);
  try {
    if (query) {
      const open = createPortalNavigator();
      const other = query.progress.filter(s => s !== "未送審");
      const groups = query.progress.includes("未送審") && other.length ? [["未送審"], other] : [query.progress];
      for (const progress of groups) {
        await open(page, "case-query", report);
        report("填寫案件查詢表單與讀取結果");
        const result = await inspectQueryPage(page, { ...query, progress }, next => { step = next; });
        console.log(`本頁已讀取 ${result.cases.length} 筆，平台共 ${result.total} 筆。`);
        for (const line of querySummaryLines(result.cases)) console.log(line);
        if (!result.cases.some(row => row.progress !== "未送審")) continue;
        step = "同步本機案件進度";
        let store: CaseStore | undefined;
        try {
          store = new CaseStore();
          refreshCaseListProgress(store, query.category, result.cases);
        } catch {
          throw Error("case_progress_sync_failed");
        } finally {
          store?.close();
        }
      }
    } else if (section) await openSection(page, section, undefined, report);
    else await page.goto("about:blank");
  } catch (error) {
    failed(error, step);
  }
  await closed;
}

main().catch((error: unknown) => {
  if (error instanceof Error && error.message === "usage") {
    console.error(usage);
    process.exitCode = 2;
  } else if (error instanceof SessionInUseError) {
    console.error("專用 Chrome 工作階段已開啟。請完成目前操作並關閉整個 BBGU 專用 Chrome 視窗，再次執行。");
    process.exitCode = 1;
  } else {
    if (error instanceof Error && "code" in error && String(error.code).startsWith("ERR_PARSE_ARGS")) {
      console.error(usage);
      process.exitCode = 2;
      return;
    }
    console.error(diagnostics.get(error instanceof Error ? error.message : "") ??
      "無法啟動專用 Chrome 工作階段，請確認已安裝 Google Chrome，且 BBGU 資料目錄可供寫入。");
    process.exitCode = 1;
  }
});
