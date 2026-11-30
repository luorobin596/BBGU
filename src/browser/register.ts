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

async function selectCalendarDate(page: Page, date: string) {
  const [year, month, day] = date.split("-").map(Number);
  await page.getByRole("columnheader", { name: /年.+月 Toggle Date and Time Screens/ }).click();
  await page.getByRole("columnheader", { name: /[0-9]+年 Toggle Date and Time/ }).click();
  await page.getByText(String(year - 1911), { exact: true }).click();
  await page.getByText(month + "月").nth(1).click();
  await page.getByRole("cell", { name: String(day) }).nth(2).click();
}

// Call after opening the register section and reconciling the requested shifts.
export async function prepareRegister(page: Page, visits: Visit[]) {
  validateVisits(visits);
  checkPortal(page);
  await page.getByRole("button", { name: "單筆申請" }).click();
  for (const visit of visits) {
    checkPortal(page);
    await filterClinic(page, visit);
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
    await page.getByRole("button", { name: "新增", exact: true }).click();
    await page.getByRole("button", { name: "確定" }).click();
    const code = selected.match(/\(([^()]+)\)$/)?.[1];
    if (!code) throw Error("missing_clinic_code");
    const row = page.getByRole("row").filter({ hasText: visit.name }).filter({ hasText: code });
    await row.getByRole("link", { name: "時間輸入" }).waitFor();
    if (await page.getByRole("link", { name: "時間輸入" }).count() === 1) {
      await page.getByRole("link", { name: "時間輸入" }).click();
    } else {
      await row.getByRole("link", { name: "時間輸入" }).click();
    }
    await page.getByRole("radio", { name: "持續" }).check();
    for (const t of visit.times) {
      await page.locator("#EVENT_START_AD_TW").click();
      await page.getByRole("button", { name: "calendar" }).first().click();
      await selectCalendarDate(page, t.startDate);
      await page.locator("#PRD_SDATE_HM").selectOption(t.startTime);
      await page.getByRole("button", { name: "calendar" }).nth(1).click();
      await selectCalendarDate(page, t.endDate);
      await page.locator("#PRD_EDATE_HM").selectOption(t.endTime);
      await page.getByRole("button", { name: "新增時間" }).click();
      await page.getByRole("button", { name: "確定" }).click();
      let added = page.getByRole("row").filter({ hasNot: page.getByRole("link", { name: "時間輸入", exact: true }) });
      for (const date of [t.startDate, t.endDate]) {
        added = added.filter({ hasText: datePattern(date) });
      }
      for (const time of [t.startTime, t.endTime]) {
        added = added.filter({ hasText: new RegExp(time.slice(0, 2) + ":?" + time.slice(2)) });
      }
      await added.waitFor();
    }
    await page.getByRole("button", { name: "儲存" }).click();
    await page.getByRole("button", { name: "確定" }).click();
    const starts = visit.times.map(t => t.startDate).sort();
    const ends = visit.times.map(t => t.endDate).sort();
    await row.filter({ hasText: datePattern(starts[0]) })
      .filter({ hasText: datePattern(ends[ends.length - 1]) }).waitFor();
  }
  await page.getByRole("button", { name: "請預覽確認內容無誤於下一步驟進行送審" }).click();
  await page.getByRole("button", { name: "送審" }).waitFor();
  return "ready_for_review" as const;
}
