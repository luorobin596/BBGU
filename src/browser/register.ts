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
  city?: string;
  district?: string;
  kind?: "medical" | "other";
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

async function filterClinic(page: Page, visit: Visit) {
  const city = cities[visit.city?.replace("台", "臺") ?? ""];
  try {
    if (city) {
      await page.locator("#srv_city").selectOption(city);
      if (visit.district) {
        const district = page.locator("#srv_city_zip3code option").filter({
          hasText: new RegExp("^\\s*(?:\\d{3}\\s*)?" + escapePattern(visit.district) + "\\s*$"),
        });
        const zip = await district.getAttribute("value");
        if (!zip || !/^\d{3}$/.test(zip)) return;
        await page.locator("#srv_city_zip3code").selectOption(zip);
      }
    }
    if (visit.kind) await page.locator("#filter").selectOption(visit.kind === "medical" ? "1" : "2");
  } catch (error) {
    if (!(error instanceof Error && error.name === "TimeoutError")) throw error;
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

// Call after opening the register section and reconciling the requested shifts.
export async function prepareRegister(page: Page, visits: Visit[], report: (step: string) => void = () => {}) {
  validateVisits(visits);
  checkPortal(page);
  report("開啟單筆申請");
  await page.getByRole("button", { name: "單筆申請" }).click();
  for (const [index, visit] of visits.entries()) {
    report(`篩選被支援機構（${index + 1}/${visits.length}）`);
    checkPortal(page);
    await filterClinic(page, visit);
    report("搜尋並核對被支援機構");
    const clinicDropdown = page.getByLabel("", { exact: true }).locator("b");
    await expect(clinicDropdown).toHaveCount(1);
    await clinicDropdown.click();
    const search = page.locator('input[type="search"]:visible');
    await expect(search).toBeVisible();
    await search.fill(visit.code || visit.name);
    const selected = visit.code ? visit.name + "(" + visit.code + ")" :
      (await page.getByRole("treeitem", { name: new RegExp("^" + escapePattern(visit.name) + "\\([^()]+\\)$") }).innerText()).trim();
    const clinic = page.getByRole("treeitem", { name: selected, exact: true });
    await expect(clinic).toBeVisible();
    await clinic.click();
    const timeLinks = page.getByRole("link", { name: "時間輸入" });
    const existingLinks = await timeLinks.count();
    report("新增被支援機構");
    await page.getByRole("button", { name: "新增", exact: true }).click();
    report("確認新增被支援機構");
    await page.getByRole("button", { name: "確定" }).click();
    report("等待新增機構的「時間輸入」連結");
    await timeLinks.nth(existingLinks).waitFor();

    const code = selected.match(/\(([^()]+)\)$/)?.[1];
    if (!code) throw Error("missing_clinic_code");
    const namedRows = page.getByRole("row").filter({ has: timeLinks })
      .filter({ has: page.getByRole("cell", { name: visit.name, exact: true })
        .or(page.getByRole("cell", { name: selected, exact: true })) });
    const codedRows = page.getByRole("row").filter({ has: timeLinks })
      .filter({ hasText: visit.name }).filter({ hasText: code });
    const row = await namedRows.count() === 1 ? namedRows : codedRows;
    report("開啟被支援機構的「時間輸入」");
    if (existingLinks === 0 && await timeLinks.count() === 1) {
      await page.getByRole("link", { name: "時間輸入" }).click();
    } else {
      await row.getByRole("link", { name: "時間輸入" }).click();
    }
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
      await page.getByRole("button", { name: "新增時間" }).click();
      await page.getByRole("button", { name: "確定" }).click();
      let added = page.getByRole("row").filter({ hasNot: page.getByRole("link", { name: "時間輸入", exact: true }) });
      for (const date of [t.startDate, t.endDate]) {
        added = added.filter({ hasText: datePattern(date) });
      }
      for (const time of [t.startTime, t.endTime]) {
        added = added.filter({ hasText: new RegExp(time.slice(0, 2) + ":?" + time.slice(2)) });
      }
      report("核對新增時段列表");
      await added.waitFor();
    }
    report("儲存機構時段");
    await page.getByRole("button", { name: "儲存" }).click();
    report("確認儲存機構時段");
    await page.getByRole("button", { name: "確定" }).click();
  }
  report("進入送審前預覽");
  await page.getByRole("button", { name: "請預覽確認內容無誤於下一步驟進行送審" }).click();
  report("確認已到達人工預覽");
  await page.getByRole("button", { name: "送審" }).waitFor();
  return "ready_for_review" as const;
}
