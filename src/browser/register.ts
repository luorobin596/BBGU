import { expect } from "playwright/test";
import type { Page } from "playwright";
import { checkPortal } from "./portal.js";

const cities: Record<string, string> = {
  臺北市: "01", 臺中市: "03", 臺南市: "05", 高雄市: "07", 基隆市: "11", 新竹市: "12",
  嘉義市: "22", 新北市: "31", 桃園市: "32", 新竹縣: "33", 宜蘭縣: "34", 苗栗縣: "35",
  彰化縣: "37", 南投縣: "38", 雲林縣: "39", 嘉義縣: "40", 屏東縣: "43", 澎湖縣: "44",
  花蓮縣: "45", 臺東縣: "46", 金門縣: "90", 連江縣: "91",
};

export interface Visit {
  name: string;
  code?: string;
  locationId?: string;
  city?: string;
  district?: string;
  kind?: "medical" | "other";
  address?: string;
  optionKey?: string;
  distinctLocation?: boolean;
  times: { startDate: string; startTime: string; endDate: string; endTime: string }[];
}

function validDate(date: string) {
  if (!/^\d{4}-\d\d-\d\d$/.test(date)) return false;
  const parsed = new Date(date + "T00:00:00Z");
  return Number.isFinite(+parsed) && parsed.toISOString().startsWith(date) && +date.slice(0, 4) > 1911;
}

export function validateVisits(visits: Visit[]) {
  if (!Array.isArray(visits) || !visits.length) throw Error("missing_locations");
  for (const visit of visits) {
    if (!visit.name?.trim() || !Array.isArray(visit.times) || !visit.times.length) throw Error("incomplete_visit");
    if (visit.kind !== undefined && !["medical", "other"].includes(visit.kind)) throw Error("invalid_kind");
    for (const t of visit.times) {
      if (!validDate(t.startDate) || !validDate(t.endDate) ||
          ![t.startTime, t.endTime].every(s => typeof s === "string" && /^(?:[01]\d|2[0-3])[0-5]\d$/.test(s)) ||
          t.startDate + t.startTime >= t.endDate + t.endTime) throw Error("invalid_interval");
    }
  }
}

function escapePattern(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

type Clinic = Omit<Visit, "times">;

export function clinicOption(label: string) {
  const match = /^(.+?)\s*[（(]([A-Za-z0-9-]{1,32})[)）](?:\s*(.*))?$/.exec(label.trim());
  return match && { name: match[1].trim(), code: match[2], detail: (match[3] ?? "").trim() };
}

export function matchesClinicOption(label: string, visit: Clinic, optionKey?: string | null) {
  const option = clinicOption(label);
  return !!option && option.name === visit.name && (!visit.code || visit.code === option.code) &&
    (!visit.address || option.detail.includes(visit.address)) && (!visit.optionKey || visit.optionKey === optionKey);
}

export function matchesClinicRow(cells: string[], visit: Clinic, code: string, optionKey?: string | null) {
  const values = cells.map(value => value.trim());
  const combined = values.some(value => {
    const option = clinicOption(value);
    return option?.name === visit.name && option.code === code;
  });
  const named = values.includes(visit.name) && values.includes(code);
  return (combined || named) && (!visit.address || values.some(value => value.includes(visit.address!))) &&
    (!visit.optionKey || visit.optionKey === optionKey);
}

async function filterClinic(page: Page, visit: Clinic) {
  const city = cities[visit.city?.replace("台", "臺") ?? ""];
  if (visit.city && !city) throw Error("unknown_location_region");
  if (city) {
    const select = page.locator("#srv_city");
    await select.selectOption(city);
    if (await select.inputValue() !== city) throw Error("location_filter_mismatch");
    if (visit.district) {
      const district = page.locator("#srv_city_zip3code option").filter({
        hasText: new RegExp("^\\s*(?:\\d{3}\\s*)?" + escapePattern(visit.district) + "\\s*$"),
      });
      if (await district.count() !== 1) throw Error("unknown_location_region");
      const zip = await district.getAttribute("value");
      if (!zip || !/^\d{3}$/.test(zip)) throw Error("unknown_location_region");
      const selectDistrict = page.locator("#srv_city_zip3code");
      await selectDistrict.selectOption(zip);
      if (await selectDistrict.inputValue() !== zip) throw Error("location_filter_mismatch");
    }
  }
  if (visit.kind) {
    const select = page.locator("#filter");
    const value = visit.kind === "medical" ? "1" : "2";
    await select.selectOption(value);
    if (await select.inputValue() !== value) throw Error("location_filter_mismatch");
  }
}

function datePattern(date: string) {
  const [year, month, day] = date.split("-").map(Number);
  return new RegExp(`(?:${year}|${year - 1911})[年/.-]0?${month}[月/.-]0?${day}(?!\\d)`);
}

async function selectCalendarDate(page: Page, date: string, label: string, report: (step: string) => void) {
  const [year, month, day] = date.split("-").map(Number);
  report(label + "：開啟月份面板");
  await page.getByRole("columnheader", { name: /年.+月 Toggle Date and Time Screens/ }).click();
  report(label + "：開啟年份面板");
  await page.getByRole("columnheader", { name: /^(?:[0-9]+)?年(?: Toggle Date and Time(?: Screens)?)?$/ }).click();
  report(label + "：選取民國年");
  await page.getByText(String(year - 1911), { exact: true }).click();
  report(label + "：選取月份");
  await page.getByText(month + "月", { exact: true }).filter({ visible: true }).click();
  report(label + "：選取日期");
  await page.getByRole("cell", { name: String(day), exact: true })
    .and(page.locator(":not(.old):not(.new):not(.disabled):not([aria-disabled=true])"))
    .filter({ visible: true }).click();
}

function matchesDateValue(value: string, expected: string) {
  const parts = /^(\d{2,4})[/-](\d{1,2})[/-](\d{1,2})$/.exec(value.trim());
  if (!parts) return false;
  const [year, month, day] = expected.split("-").map(Number);
  return Number(parts[1]) === (parts[1].length === 4 ? year : year - 1911) &&
    Number(parts[2]) === month && Number(parts[3]) === day;
}

async function verifyTimeInputs(page: Page, interval: Visit["times"][number], report: (step: string) => void) {
  report("新增前核對開始日期");
  const start = page.locator("#EVENT_START_AD_TW");
  if (!matchesDateValue(await start.inputValue(), interval.startDate)) throw Error("date_selection_mismatch");
  report("新增前核對結束日期");
  const calendar = page.getByRole("button", { name: "calendar" }).nth(1);
  // On a paired date picker each calendar shares a container with its own date input.
  const group = calendar.locator("xpath=ancestor::*[.//input[not(@type) or @type='text' or @type='date']][1]");
  const end = group.locator('input:is(:not([type]), [type=text], [type=date]):visible');
  if (await end.count() !== 1 || await end.getAttribute("id") === "EVENT_START_AD_TW" ||
      !matchesDateValue(await end.inputValue(), interval.endDate)) throw Error("date_selection_mismatch");
  report("新增前核對起訖時間");
  if (await page.locator("#PRD_SDATE_HM").inputValue() !== interval.startTime ||
      await page.locator("#PRD_EDATE_HM").inputValue() !== interval.endTime) throw Error("time_selection_mismatch");
}

async function findClinic(page: Page, visit: Clinic, report: (step: string) => void, location = "", keyword?: string) {
  checkPortal(page);
  await filterClinic(page, visit);
  report("開啟機構搜尋選單" + location);
  const arrows = page.getByLabel("", { exact: true }).locator("b").filter({ visible: true });
  let clinicDropdown = arrows;
  if (await arrows.count() > 1) {
    // Prefer the input area shared with the institution type filter over saved rows.
    const area = page.locator("#filter").locator("xpath=ancestor::*[.//*[@aria-labelledby or @aria-label]//b][1]");
    clinicDropdown = arrows.and(area.locator("b"));
  }
  const select2 = await clinicDropdown.locator("xpath=ancestor::*[contains(concat(' ',normalize-space(@class),' '),' select2-container ')]").count() > 0;
  await clinicDropdown.click();

  report("輸入機構名稱或代碼" + location);
  const openPanel = page.locator(".select2-dropdown:visible");
  const allSearch = page.locator('input[type="search"]:visible');
  if (select2) await openPanel.waitFor();
  else await allSearch.first().waitFor();
  const scoped = select2 || await openPanel.count() > 0;
  const search = scoped ? openPanel.locator('input[type="search"]:visible') : allSearch;
  await search.fill(visit.code || keyword || visit.name);

  report("核對並選取唯一機構候選" + location);
  const options = scoped ? openPanel : page;
  const items = options.getByRole("treeitem");
  await items.first().waitFor();
  const matches = [];
  for (const item of await items.all()) {
    const label = (await item.innerText()).trim();
    if (matchesClinicOption(label, visit, await item.getAttribute("data-location-key"))) matches.push({ item, label });
  }
  if (matches.length !== 1) throw Error(matches.length > 1 ? "ambiguous_clinic_codes" : "clinic_not_verified");
  const [{ item: clinic, label: selected }] = matches;
  const code = clinicOption(selected)!.code;
  return { clinic, selected, code };
}

export async function lookupRegisterCode(page: Page, visit: Clinic, report: (step: string) => void, keyword?: string) {
  checkPortal(page);
  await page.getByRole("button", { name: "單筆申請" }).click();
  return (await findClinic(page, visit, report, "", keyword)).code;
}

async function clinicRows(page: Page) {
  const rows = page.getByRole("row").filter({ has: page.getByRole("link", { name: "時間輸入", exact: true }) });
  const result = [];
  for (const row of await rows.all()) {
    const cells = (await row.getByRole("cell").allTextContents()).map(s => s.trim());
    const optionKey = await row.getAttribute("data-location-key");
    result.push({ row, cells, optionKey, signature: JSON.stringify([cells, optionKey]) });
  }
  return result;
}

function retainsRows(previous: string[], current: string[]) {
  const remaining = [...current];
  return previous.every(signature => {
    const index = remaining.indexOf(signature);
    if (index < 0) return false;
    remaining.splice(index, 1);
    return true;
  });
}

// Call after opening the register section and reconciling the requested shifts.
export async function prepareRegister(page: Page, visits: Visit[], report: (step: string) => void = () => {}) {
  validateVisits(visits);
  checkPortal(page);
  report("開啟單筆申請");
  await page.getByRole("button", { name: "單筆申請" }).click();
  let previous: string[] = [];
  for (const [index, visit] of visits.entries()) {
    report(`篩選被支援機構（${index + 1}/${visits.length}）`);
    const location = `（機構 ${index + 1}/${visits.length}）`;
    const before = await clinicRows(page);
    if (before.length !== previous.length || !retainsRows(previous, before.map(r => r.signature)))
      throw Error("location_rows_changed");
    const { clinic, code } = await findClinic(page, visit, report, location);
    await clinic.click();
    report("新增被支援機構");
    checkPortal(page);
    await page.getByRole("button", { name: "新增", exact: true }).click();
    report("確認新增被支援機構");
    checkPortal(page);
    await page.getByRole("button", { name: "確定", exact: true }).click();
    report("等待新增機構的「時間輸入」連結");
    await page.getByRole("link", { name: "時間輸入", exact: true }).nth(previous.length).waitFor();
    const addedRows = await clinicRows(page);
    if (addedRows.length !== previous.length + 1 || !retainsRows(previous, addedRows.map(r => r.signature)))
      throw Error("location_rows_changed");
    const matches = addedRows.filter(r => matchesClinicRow(r.cells, visit, code, r.optionKey));
    if (matches.length !== 1 || previous.includes(matches[0].signature)) throw Error("ambiguous_location_row");
    const row = matches[0].row;
    report("開啟被支援機構的「時間輸入」");
    await row.getByRole("link", { name: "時間輸入", exact: true }).click();
    report("選擇「持續」時段");
    await page.getByRole("radio", { name: "持續" }).check();
    for (const [i, t] of visit.times.entries()) {
      report(`輸入支援開始日期（機構 ${index + 1}/${visits.length}，時段 ${i + 1}/${visit.times.length}）`);
      await page.locator("#EVENT_START_AD_TW").click();
      await page.getByRole("button", { name: "calendar" }).first().click();
      await selectCalendarDate(page, t.startDate, "支援起日", report);
      report("輸入支援開始時間");
      await page.locator("#PRD_SDATE_HM").selectOption(t.startTime);
      report("輸入支援結束日期");
      await page.getByRole("button", { name: "calendar" }).nth(1).click();
      await selectCalendarDate(page, t.endDate, "支援迄日", report);
      report("輸入支援結束時間");
      await page.locator("#PRD_EDATE_HM").selectOption(t.endTime);
      await verifyTimeInputs(page, t, report);
      report("新增並確認支援時段");
      checkPortal(page);
      await page.getByRole("button", { name: "新增時間" }).click();
      checkPortal(page);
      await page.getByRole("button", { name: "確定", exact: true }).click();
      let added = page.getByRole("row").filter({ hasNot: page.getByRole("link", { name: "時間輸入", exact: true }) });
      for (const date of [t.startDate, t.endDate]) {
        added = added.filter({ hasText: datePattern(date) });
      }
      for (const time of [t.startTime, t.endTime]) {
        added = added.filter({ hasText: new RegExp(time.slice(0, 2) + ":?" + time.slice(2)) });
      }
      report("核對新增時段列表");
      await added.waitFor();
      if (await added.count() !== 1) throw Error("ambiguous_time_row");
    }
    report("儲存機構時段");
    checkPortal(page);
    await page.getByRole("button", { name: "儲存" }).click();
    report("確認儲存機構時段");
    checkPortal(page);
    await page.getByRole("button", { name: "確定", exact: true }).click();
    const saved = await clinicRows(page);
    if (saved.length !== previous.length + 1 || !retainsRows(previous, saved.map(r => r.signature)) ||
        saved.filter(r => matchesClinicRow(r.cells, visit, code, r.optionKey)).length !== 1) throw Error("location_rows_changed");
    previous = saved.map(r => r.signature);
  }
  report("讀取登錄案件編號");
  checkPortal(page);
  const field = page.locator("#main_form #SUP_ID");
  let caseNumber: string | null = null;
  try {
    await field.waitFor({ state: "visible", timeout: 2000 });
    if (await field.evaluate(el => el instanceof HTMLInputElement && el.readOnly && el.type === "text",
      undefined, { timeout: 1500 })) {
      caseNumber = (await field.inputValue({ timeout: 1500 })).trim() || null;
    }
  } catch {
    // A missing number must not prevent the user from reviewing the application.
  }
  report("進入送審前預覽");
  checkPortal(page);
  await page.getByRole("button", { name: "請預覽確認內容無誤於下一步驟進行送審", exact: true }).click();
  report("核對預覽確認提示");
  const prompt = page.getByText("確定要送此筆支援資料？", { exact: true }).filter({ visible: true });
  await prompt.waitFor();
  checkPortal(page);
  // Scope the confirmation to the prompt, never the page or a later submission.
  const panel = prompt.locator("xpath=ancestor::*[not(self::body or self::html) and .//button][1]");
  const confirm = panel.getByRole("button", { name: "確定", exact: true });
  if (await confirm.count() !== 1) throw Error("ambiguous_preview_confirmation");
  await confirm.click();
  report("確認已到達人工預覽");
  await prompt.waitFor({ state: "hidden" });
  await page.getByRole("button", { name: "送審", exact: true }).waitFor();
  checkPortal(page);
  return caseNumber;
}
