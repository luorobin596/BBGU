import type { Page } from "playwright";
import { checkPortal } from "./portal.js";
import type { Query } from "../workflows/case-query.js";

const categories = { register: "01", change: "02", cancel: "03" } as const;
const statuses = ["審核中", "已核准", "不核准", "退回", "註銷", "申請撤案"];
const fields = {
  caseNumber: "#main_form #SUP_ID", institutionCode: "#BAS_SEQ", institutionName: "#main_form #BAS_NAME",
  practitionerId: "#DOC_SEQ", practitionerName: "#DOC_NAME",
} as const;

export interface ListQuery extends Query {
  category: keyof typeof categories;
  progress: string[];
  institutionName?: string;
  practitionerId?: string;
  practitionerName?: string;
}

export function validateListQuery(q: ListQuery) {
  if (!q || !Object.hasOwn(categories, q.category) || !Array.isArray(q.progress) || !q.progress.length ||
      !q.progress.every(s => s === "未送審" || statuses.includes(s))) throw Error("invalid_query");
  if (Object.hasOwn(q, "printCaseNumber")) throw Error("case_download_unsupported");
  for (const key of Object.keys(fields) as (keyof typeof fields)[]) {
    if (q[key] !== undefined && (typeof q[key] !== "string" || !q[key]?.trim())) throw Error("invalid_query");
  }
  if (!q.caseNumber && !q.dates) throw Error("missing_query_key");
  if (q.dates) {
    const { from, to } = q.dates;
    for (const day of [from, to]) {
      const parsed = new Date(day);
      if (!/^\d{4}-\d\d-\d\d$/.test(day) || !Number.isFinite(+parsed) ||
          !parsed.toISOString().startsWith(day)) throw Error("invalid_dates");
    }
    if (from < "2023-08-02" || from > to || to > (Number(from.slice(0, 4)) + 2) + from.slice(4))
      throw Error("portal_date_limit");
  }
}

type ReportStep = (step: string) => void;

const counterLabel = /目前筆數\s*[/／]\s*總筆數\s*[:：]/;
const displayedCounts = new RegExp(counterLabel.source + String.raw`\s*(\d+)\s*[/／]\s*(\d+)(?![\d.,])`);

function queryResultIndicators(page: Page) {
  const success = page.getByText(/^查詢成功\s*[！!]\s*共\s*\d+\s*筆資料$/).filter({ visible: true });
  const empty = page.getByText("您輸入的條件範圍查無資料，請重新輸入").filter({ visible: true });
  return { success, empty, result: success.or(empty).first() };
}

export async function readCaseQueryTotal(page: Page, report: ReportStep = () => {}) {
  const { success, empty, result } = queryResultIndicators(page);
  await result.waitFor();
  checkPortal(page);
  if (await empty.isVisible()) {
    report("核對查無資料頁面的筆數");
    const counter = page.getByText(counterLabel).filter({ visible: true });
    // The label and total may be rendered in neighboring elements.
    const completeCounter = counter.or(counter.locator("xpath=..")).or(counter.locator("xpath=../.."))
      .filter({ hasText: displayedCounts }).first();
    await completeCounter.waitFor();
    checkPortal(page);
    const counts = displayedCounts.exec(await completeCounter.innerText());
    if (!counts || counts[1] !== "0" || counts[2] !== "0") throw Error("unexpected_result");
    if (!await success.isVisible()) return 0;
    if (!/^查詢成功\s*[！!]\s*共\s*0\s*筆資料$/.test((await success.innerText()).trim()))
      throw Error("unexpected_result");
    return 0;
  }
  const total = Number((await success.innerText()).match(/\d+/)?.[0]);
  if (!Number.isSafeInteger(total)) throw Error("unexpected_result");
  return total;
}

async function selectDate(page: Page, day: string, end: boolean, report: ReportStep) {
  const [year, month, date] = day.split("-").map(Number);
  const calendars = page.getByRole("button", { name: "calendar" });
  const label = end ? "支援迄日" : "支援起日";
  report(label + "：開啟日曆");
  if (end) await calendars.nth(1).click();
  else await calendars.first().click();
  report(label + "：切換月份標題");
  await page.getByRole("columnheader", { name: /年.+月 Toggle Date and Time Screens/ }).click();
  report(label + "：切換年份標題");
  await page.getByRole("columnheader", { name: "年 Toggle Date and Time Screens" }).click();
  report(label + "：選擇民國年");
  await page.getByText(String(year - 1911), { exact: true }).click();
  report(label + "：選擇月份");
  await page.getByText(month + "月", { exact: true }).filter({ visible: true }).click();
  report(label + "：選擇日期");
  await page.getByRole("cell", { name: String(date), exact: true })
    .and(page.locator(":not(.old):not(.new):not(.disabled):not([aria-disabled=true])"))
    .filter({ visible: true }).click();
}

export async function inspectQueryPage(page: Page, q: ListQuery, report: ReportStep = () => {}) {
  validateListQuery(q);
  const draft = q.progress.includes("未送審");
  if (draft && q.progress.some(s => s !== "未送審")) throw Error("separate_status_searches");
  checkPortal(page);
  report("等待案件查詢表單");
  const form = page.locator("#main_form").filter({ visible: true });
  await form.waitFor();
  checkPortal(page);
  if (await queryResultIndicators(page).result.isVisible()) throw Error("fresh_query_form_required");
  report("選取申請類別（SearchType）");
  const category = page.locator("select#SearchType").filter({ visible: true });
  if (await category.inputValue() !== categories[q.category])
    await category.selectOption(categories[q.category]);
  if (draft) {
    report("選取「未送審」");
    await form.getByRole("radio", { name: "未送審" }).check();
  } else {
    const other = form.getByRole("radio", { name: "其他狀態" });
    if (await other.isVisible()) {
      report("選取「其他狀態」");
      await other.check();
    }
    for (const [i, status] of statuses.entries()) {
      report("設定進度「" + status + "」");
      const box = form.locator("#SearchStatus2_0" + (i + 1));
      if (q.progress.includes(status)) await box.check();
      else if (await box.count() && await box.isChecked()) await box.uncheck();
    }
  }
  for (const key of Object.keys(fields) as (keyof typeof fields)[]) {
    report("設定查詢欄位 " + fields[key]);
    const field = page.locator(fields[key]).filter({ visible: true });
    if (q[key] === undefined && !(await field.count())) continue;
    if (q[key] !== undefined || await field.inputValue()) await field.fill(q[key] ?? "");
  }
  if (q.dates) {
    await selectDate(page, q.dates.from, false, report);
    await selectDate(page, q.dates.to, true, report);
  }
  // The portal's date pickers can match adjacent months. Verify the actual form values.
  report("核對支援起訖欄位");
  const dateInputs = page.locator("#main_form input:is([type=text], input:not([type])):visible:not(#SUP_ID, #BAS_SEQ, #BAS_NAME, #DOC_SEQ, #DOC_NAME)");
  const dateValues: string[] = [];
  for (const input of await dateInputs.all()) {
    const value = await input.inputValue();
    if (/^\d{2,3}\/\d{1,2}\/\d{1,2}$/.test(value)) {
      if (!q.dates) await input.fill("");
      else {
        const [year, month, day] = value.split("/").map(Number);
        dateValues.push([year + 1911, String(month).padStart(2, "0"), String(day).padStart(2, "0")].join("-"));
      }
    }
  }
  if (q.dates && (dateValues.length !== 2 || dateValues[0] !== q.dates.from || dateValues[1] !== q.dates.to))
    throw Error("date_selection_mismatch");
  checkPortal(page);
  report("按下查詢「送出」");
  await form.getByRole("button", { name: "送出", exact: true }).click();
  report("等待平台查詢結果");
  const total = await readCaseQueryTotal(page, report);
  if (!total) return { cases: [], total };
  report("辨識查詢結果表頭與資料列");
  const table = page.getByRole("table").filter({ has: page.getByRole("columnheader", { name: "案件編號" }) });
  const headers = (await table.getByRole("columnheader").allTextContents()).map(s => s.trim());
  const columns = ["案件編號", "申請進度", "送審日期"].map(name => {
    const index = headers.indexOf(name);
    if (draft && name === "送審日期" && index < 0) return -1;
    if (index < 0 || headers.lastIndexOf(name) !== index) throw Error("unknown_columns");
    return index;
  });
  const rows = table.getByRole("row").filter({ has: page.getByRole("cell") });
  await rows.first().waitFor();
  const summaries = [];
  for (const row of await rows.all()) {
    const values = [];
    for (const index of columns) {
      if (index === -1) { values.push(""); continue; }
      const cell = row.getByRole("cell").nth(index);
      report("讀取結果欄位「" + headers[index] + "」");
      await cell.click();
      values.push((await cell.innerText()).trim());
    }
    const [number, progress, date] = values;
    if (!number || (q.caseNumber && number !== q.caseNumber) || !q.progress.includes(progress) ||
        (progress !== "未送審" && !/^\d{7}$/.test(date))) throw Error("unexpected_result");
    summaries.push({ caseNumber: number, progress, rocSubmittedDate: date || null });
  }
  return { cases: summaries, total };
}

// Read only a detail table that associates an institution and both endpoints on each row.
export async function readSupportIntervals(page: Page, caseNumber: string, mode: "query" | "removal" = "query") {
  checkPortal(page);
  const list = page.getByRole("table").filter({ has: page.getByRole("columnheader", { name: "案件編號", exact: true }) });
  const row = list.getByRole("row").filter({ has: page.getByRole("cell", { name: caseNumber, exact: true }) });
  const browse = row.getByRole("link", { name: "瀏覽", exact: true });
  const rows = await row.count();
  const links = await browse.count();
  // Only a unique result without a detail entry permits local fallback.
  if (mode === "removal" && (rows !== 1 || links > 1 ||
      (!links && await row.getByText("瀏覽", { exact: true }).count()))) throw Error("ambiguous_support_details");
  if (rows !== 1 || links !== 1) return [];
  await browse.click();
  const back = page.getByRole("button", { name: "取消", exact: true });
  await back.waitFor();
  checkPortal(page);
  const table = page.getByRole("table").filter({ has: page.getByRole("columnheader", { name: "開始日期", exact: true }) });
  const intervals = [];
  const tables = await table.count();
  let invalidDetails = tables > 1;
  if (tables === 1) {
    const headers = (await table.getByRole("columnheader").allTextContents()).map(text => text.trim());
    const columns = ["被支援機構代碼", "開始日期", "結束日期"].map(label =>
      headers.indexOf(label) === headers.lastIndexOf(label) ? headers.indexOf(label) : -1);
    if (columns.every(index => index >= 0)) {
      for (const entry of await table.getByRole("row").filter({ has: page.getByRole("cell") }).all()) {
        const cells = await entry.getByRole("cell").allTextContents();
        const [code, from, to] = columns.map(index => cells[index]?.trim() ?? "");
        const startAt = detailTime(from), endAt = detailTime(to);
        if (!/^[A-Za-z0-9]+$/.test(code) || !startAt || !endAt || startAt >= endAt) {
          invalidDetails = true;
          intervals.length = 0;
          break;
        }
        intervals.push({ institutionCode: code, startAt, endAt });
      }
    }
  }
  checkPortal(page);
  await back.click();
  await row.waitFor();
  checkPortal(page);
  if (invalidDetails || (mode === "removal" && !intervals.length)) throw Error("ambiguous_support_details");
  return intervals;
}

export function detailTime(text: string) {
  const match = /^(\d{3,4})[/-](\d{1,2})[/-](\d{1,2})\s+(?:星期[一二三四五六日]\s+)?(\d{2}):(\d{2})$/.exec(text);
  if (!match) return;
  const year = Number(match[1]) + (match[1].length === 3 ? 1911 : 0);
  const time = year + "-" + match[2].padStart(2, "0") + "-" + match[3].padStart(2, "0") + "T" + match[4] + ":" + match[5];
  const date = new Date(time + ":00Z");
  if (Number.isFinite(+date) && date.toISOString().slice(0, 16) === time) return time;
}
