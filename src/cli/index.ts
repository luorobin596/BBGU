#!/usr/bin/env node
import { missingReply } from "../workflows/manual-deletion.js";
import { busyMessage } from "../shared/busy.js";
import { acceptanceCommand } from "./acceptance.js";
import { offlineActive } from "../shared/mode.js";
import { sessionStatus, sharedOperation } from "./shared.js";
import { claim, installedEndpoint, sessionAccessCheck } from "../shared/runtime.js";
import { runRemoval } from "./removal.js";
import { QuerySession } from "./query-session.js";
import { createInterface } from "node:readline/promises";
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { openSession, reserveBrowser, SessionInUseError } from "../browser/session.js";
import { openSection, sections, type Section } from "../browser/portal.js";
import { registrationReporter } from "./register.js";
import { checkRegistrationWithSessionInUse, runRegisterCommand } from "../workflows/register-command.js";
import { CaseStore } from "../records/store.js";
import { recordLocalRegistration } from "../workflows/reconcile.js";
import { parseRegistration, resolveSubmittedIntervals, registrationDetails } from "../workflows/register.js";
import { LocationResolutionError } from "../workflows/institution-resolution.js";
import { confirmSettings, runSettingsCommand } from "./settings.js";


const usage = "BBGU\nUsage: bbgu acceptance <start|status|query|check|recover|stop>\n       bbgu session\n       bbgu session-status\n       bbgu session-access-check\n       bbgu session-recover --confirmed-closed (close verified leftover BBGU Chrome)\n       bbgu portal <register|change|cancel|case-query>\n       bbgu register --input <confirmed-visits.json>\n       bbgu removal-result --id <request-id>\n       bbgu register-report --id <local-id> --progress <未送審|審核中>\n       bbgu register-reconcile --id <local-id> [--case-number <portal-case-number>]\n       bbgu register-reconcile --id <local-id> --case-number <portal-case-number> --progress <status> --submitted-date <YYYY-MM-DD> --input <submitted-visits.json>\n       bbgu case-query --input <query.json> [--force-refresh] [--continue]\n       bbgu cancel --input <cancel.json>\n       bbgu change --input <change.json>\n       bbgu settings <find-institution|find-shift|propose-institution|propose-shift> --input <settings.json>\n       bbgu settings <apply|result> --id <request-id>";
async function readInput(path: string) {
  if (path === "-" && process.send) {
    let input = "";
    for await (const chunk of process.stdin) input += chunk;
    return JSON.parse(input);
  }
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
  invalid_removal: "請核對原案識別碼或日期、進度及變更前後的時段。",
  invalid_query: "查詢欄位格式錯誤，請比對 examples/case-query.json 的 category、progress 與欄位格式。",
  case_download_unsupported: "案件查詢已移除下載功能，請從輸入檔移除 printCaseNumber。",
  missing_query_key: "請在查詢檔中提供 caseNumber 或 dates。",
  invalid_dates: "請提供有效的 dates.from 與 dates.to，格式為 YYYY-MM-DD。",
  portal_date_limit: "支援日期須自 2023-08-02 起，起日須早於或等於迄日，區間最多兩年。",
  debug_enabled: "已啟用 DEBUG 或 PWDEBUG，請關閉這些除錯設定後再執行。",
  invalid_visits: "登錄檔內的機構或支援時段格式錯誤。",
  incomplete_institution: "請先確認每個地點的全名、縣市、行政區及類別，並核對分組與完整起訖。",
  settings_terminal_required: "設定異動須在本人可操作的終端逐筆核准。",
  ambiguous_location: "有多個地點符合，請選定地點後再執行。",
  institution_conflict: "機構名稱、地區或類別與本機已確認的代碼資料不符。請核對機構後再執行。",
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

function notifyQuery(result: object) {
  if (process.connected) process.send?.(result, () => {});
}

type Terminal = ReturnType<typeof createInterface>;
async function offerManualDeletion(result: unknown, active?: Terminal) {
  const parsed = missingReply.safeParse(result);
  if (!parsed.success || process.send) return;
  const { draft } = parsed.data;
  console.log("平台查詢證據｜" + JSON.stringify(parsed.data.evidence));
  console.log("本機歷史｜" + JSON.stringify(parsed.data.localHistory));
  console.log("平台各進度均查無案件 " + draft.caseNumber + "。本機仍為未送審。");
  if (!process.stdin.isTTY || !process.stderr.isTTY) return;
  const terminal = active ?? createInterface({ input: process.stdin, output: process.stderr });
  const signal = AbortSignal.timeout(55_000);
  try {
    if (draft.handoff) console.log("先前已交接刪除操作，補記僅更新原案，不會重新登錄。");
    else if (await terminal.question("您已自行在平台刪除此案嗎？輸入「是」確認：", { signal }) !== "是") return;
    for (const i of draft.intervals) console.error(i.institutionCode, i.startAt, i.endAt);
    if (await terminal.question("僅補記本機已刪除並解除此案防重。輸入原案號核准：", { signal }) !== draft.caseNumber || signal.aborted) return;
    const store = new CaseStore();
    try { console.log(JSON.stringify(store.recordManualDeletion(draft))); }
    finally { store.close(); }
  } catch { console.error("未完成本機補記，請重新核對原案。"); }
  finally { if (!active) terminal.close(); }
}

async function runShared(command: "case-query" | "cli-register" | "cancel" | "change", input: unknown, active?: Terminal) {
  if (command === "cli-register" && installedEndpoint())
    console.error("請在專用 Chrome 完成登入與核對。逐組關閉預覽分頁後取得本機識別碼，關頁不代表送件。");
  const result = await sharedOperation(command, input);
  if (!result) return false;
  if (result.status === "session_busy") console.error(busyMessage);
  notifyQuery(result);
  if (result.status === "manual_deletion_check") await offerManualDeletion(result, active);
  else console.log(JSON.stringify(result));
  if (["session_busy", "needs_verification", "session_recovery_required", "failed"].includes(result.status))
    process.exitCode = 1;
  return true;
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { "confirmed-closed": { type: "boolean" }, help: { type: "boolean", short: "h" }, input: { type: "string" },
      id: { type: "string" }, "case-number": { type: "string" }, progress: { type: "string" },
      "submitted-date": { type: "string" }, "force-refresh": { type: "boolean" }, continue: { type: "boolean" } },
  });
  if (!positionals.length || values.help) {
    console.log(usage);
    return;
  }
  if (positionals[0] === "acceptance" || offlineActive()) {
    const status = positionals[0] === "session-status" && process.argv.length === 3;
    if (!status && (positionals[0] !== "acceptance" || process.argv.length !== 4 || !positionals[1])) {
      console.error("離線驗收期間僅允許 bbgu acceptance 及 session-status。");
      process.exitCode = 1;
      return;
    }
    try {
      const result = await acceptanceCommand(status ? "status" : positionals[1]);
      console.log(JSON.stringify(result));
    } catch (error) {
      if (error instanceof Error && ["chrome_unverified", "chrome_recovery_required", "chrome_exit_timeout"].includes(error.message)) {
        console.error(error.message === "chrome_recovery_required"
          ? "請先確認專用視窗已關閉，再執行 acceptance recover。"
          : "無法確認專用 Chrome 身分或退出狀態，已停止復原。請保留紀錄，勿強制結束其他 Chrome。");
        process.exitCode = 1;
        return;
      }
      console.error("驗收操作已停止。請確認使用已更新的 BBGU 安裝、本人終端及系統確認，並檢查驗收視窗及設定。");
      process.exitCode = 1;
    }
    return;
  }
  if ((values["force-refresh"] || values.continue) && positionals[0] !== "case-query") throw Error("usage");
  if (positionals[0] === "settings") {
    const command = positionals[1];
    const byId = command === "apply" || command === "result";
    if (positionals.length !== 2 || (byId ? (!values.id || !!values.input) : (!values.input || !!values.id)) ||
        !["find-institution", "find-shift", "propose-institution", "propose-shift", "apply", "result"].includes(command))
      throw Error("usage");
    if (command === "apply" && (!process.stdin.isTTY || !process.stderr.isTTY)) throw Error("settings_terminal_required");
    const input = byId ? { requestId: values.id } : await readInput(values.input!);
    const store = new CaseStore();
    try { console.log(JSON.stringify(await runSettingsCommand(store, command, input, confirmSettings))); }
    finally { store.close(); }
    return;
  }
  if (positionals[0] === "session-access-check") {
    if (process.argv.length !== 3) throw Error("usage");
    try { console.log(JSON.stringify(sessionAccessCheck())); }
    catch {
      console.error("共用配置或權限無法核對，請勿啟用共用。");
      process.exitCode = 1;
    }
    return;
  }
  if (positionals.length === 1 && ["session-status", "session-recover"].includes(positionals[0])) {
    const config = installedEndpoint();
    if (!config) { console.log("single_connection"); return; }
    if (positionals[0] === "session-recover") {
      if (!values["confirmed-closed"] || !process.stdin.isTTY) throw Error("usage");
      const lock = await reserveBrowser();
      try { claim(config, true); } finally { lock.close(); }
      console.log("已清除失聯工作階段標記，下次操作需重新登入。");
    } else console.log(await sessionStatus(config));
    return;
  }
  if (values["confirmed-closed"]) throw Error("usage");
  if (positionals.length === 1 && positionals[0] === "removal-result" && values.id) {
    const store = new CaseStore();
    try { console.log(JSON.stringify(store.removalResult(values.id))); } finally { store.close(); }
    return;
  }
  let section: Section | undefined;
  let registration: Parameters<typeof runRegisterCommand>[2] | undefined;
  if (positionals.length === 1 && positionals[0] === "register-report") {
    if (!values.id || values.input || values["case-number"] || values["submitted-date"] ||
        (values.progress !== "未送審" && values.progress !== "審核中")) throw Error("usage");
    const store = new CaseStore();
    try { console.log(store.reportPreview(values.id, values.progress).status); } finally { store.close(); }
    return;
  }
  if (positionals.length === 1 && positionals[0] === "register-reconcile" &&
      values.id?.trim() && (values["case-number"] === undefined || values["case-number"].trim())) {
    const localId = values.id.trim();
    const caseNumber = values["case-number"]?.trim();
    if (values.input !== undefined) {
      const progress = values.progress?.trim();
      const submittedDate = values["submitted-date"]?.trim();
      if (!caseNumber) throw Error("missing_submitted_case_number");
      if (!progress || !submittedDate) throw Error("missing_submitted_metadata");
      const submitted = await readInput(values.input);
      let store: CaseStore | undefined;
      try {
        store = new CaseStore();
        const actual = await resolveSubmittedIntervals(submitted, store, localId);
        recordLocalRegistration(store, localId, { caseNumber, progress, submittedDate, actual });
        console.log(`submitted｜${localId}`);
      } catch (error) {
        if (error instanceof LocationResolutionError || (error instanceof Error && diagnostics.has(error.message))) throw error;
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
  } else if (positionals.length === 1 && (positionals[0] === "cancel" || positionals[0] === "change") && values.input) {
    const payload = await readInput(values.input);
    const ipc = values.input === "-" && process.send;
    if (!ipc && await runShared(positionals[0], payload)) return;
    await runRemoval(positionals[0], ipc ? payload.input : payload, result => {
      console.log(result.status === "approved_locked" ? "該案件已核准，無法變更或刪除。" : result.status);
    }, ipc ? payload.requestId : undefined);
    return;
  } else if (positionals.length === 1 && positionals[0] === "register" && values.input) {
    const payload = await readInput(values.input);
    const input = parseRegistration(payload);
    if (process.env.DEBUG || process.env.PWDEBUG) throw Error("debug_enabled");
    const store = new CaseStore();
    try { registrationDetails(input, store); } finally { store.close(); }
    if (await runShared("cli-register", payload)) return;
    registration = { input };
  } else if (positionals.length === 1 && positionals[0] === "case-query" && values.input) {
    const session = new QuerySession();
    const query = async (path: string, active?: Terminal) => {
      const input = await readInput(path);
      const filter = { ...input, forceRefresh: values["force-refresh"] || input.forceRefresh };
      if (await runShared("case-query", filter, active)) return;
      const result = await session.query(filter);
      notifyQuery(result);
      if (result.status === "manual_deletion_check") return offerManualDeletion(result, active);
      if ("stage" in result) {
        if ("evidence" in result && result.evidence) console.log("平台查詢證據｜" + JSON.stringify(result.evidence));
        console.error(`查詢停止於「${result.stage}」，原因為「${result.reason}」。`);
        process.exitCode = 1;
      } else {
        for (const row of result.cases)
          console.log(`${result.source === "local" ? "本機紀錄" : "平台核對"}｜案號 ${row.caseNumber ?? "未核實"}｜申請進度 ${row.progress}｜送審日期 ${row.submittedDate ?? "空白"}｜${row.verification}` +
            (row.detailSource === "local" ? (row.verification === "incomplete" ? "｜本機登錄預填，實際時段待核實" : "｜本機登錄紀錄") :
              row.detailSource === "user" ? "｜本人核實" : row.detailSource === "platform" ? "｜平台核實" : "") +
            (row.portalIntervals ? "｜平台明細不符 " + JSON.stringify(row.portalIntervals) : "") +
            (row.intervals.length ? row.intervals.map((i, k) => `\n  被支援機構 ${row.institutionNames?.[k] ? row.institutionNames[k] + " " : ""}${i.institutionCode}｜${[i.location?.city, i.location?.district, i.location?.address].filter(Boolean).join(" ")}｜${i.startAt} 至 ${i.endAt}`).join("") : "｜機構及支援起訖未核實"));
        if ("choices" in result && result.choices) console.log("請選擇：查既有案件的平台狀態，或搜尋期間其他案件。");
        if ("evidence" in result && result.evidence) console.log("平台查詢證據｜" + JSON.stringify(result.evidence));
        if ("localHistory" in result && result.localHistory) console.log("本機歷史｜" + JSON.stringify(result.localHistory));
        if (result.status !== "ok") console.log(result.status === "approved_locked" ? "該案件已核准，無法變更或刪除。" : result.status);
        if ("missingDetails" in result && result.missingDetails) console.log("缺少可核對的明細共 " + result.missingDetails + " 筆。");
      }
    };
    try {
      await query(values.input);
      const shared = values.continue && !!installedEndpoint();
      if (values.continue && (session.reusable || shared) && !process.send) {
        const lines = createInterface({ input: process.stdin, output: process.stderr });
        void session.closed?.then(() => lines.close());
        try {
          console.error("接續操作請輸入 case-query、register、cancel 或 change，空格後接 JSON 檔案路徑。輸入 exit 結束。");
          for await (const line of lines) {
            if ((!shared && !session.reusable) || line.trim() === "exit") break;
            const match = /^(case-query|register|cancel|change)\s+(.+)$/.exec(line.trim());
            if (!match) { console.error("請輸入操作及檔案路徑。"); continue; }
            const [, command, path] = match;
            if (command === "case-query") await query(path, lines);
            else {
              const action = command as "register" | "cancel" | "change";
              const payload = await readInput(path);
              if (shared) await runShared(action === "register" ? "cli-register" : action, payload);
              else await session.transfer(action, payload);
              break;
            }
            if (!shared && !session.reusable) break;
          }
        } finally { lines.close(); }
      }
    } finally { await session.closed; }
    return;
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
    if (section) await openSection(page, section, undefined, report);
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
  } else if (error instanceof Error && error.message === "session_access_denied") {
    console.error("session_access_denied");
    process.exitCode = 1;
  } else if (error instanceof SessionInUseError) {
    console.error("專用 Chrome 工作階段已開啟。請完成目前操作並關閉整個 BBGU 專用 Chrome 視窗，再次執行。");
    process.exitCode = 1;
  } else {
    if (error instanceof Error && "code" in error && String(error.code).startsWith("ERR_PARSE_ARGS")) {
      console.error(usage);
      process.exitCode = 2;
      return;
    }
    if (error instanceof LocationResolutionError) console.error("待核對地點｜" + JSON.stringify(error.candidates));
    console.error(diagnostics.get(error instanceof Error ? error.message : "") ??
      "無法啟動專用 Chrome 工作階段，請確認已安裝 Google Chrome，且 BBGU 資料目錄可供寫入。");
    process.exitCode = 1;
  }
});
