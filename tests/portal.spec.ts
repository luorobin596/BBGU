import { test, expect } from "@playwright/test";
import { openSection, portalHome, sections, type Section } from "../src/browser/portal";
import { validateVisits } from "../src/browser/register";

test.beforeEach(async ({ context }) => { await context.route("**/*", route => route.abort()); });

for (const section of Object.keys(sections) as Section[]) {
  test("manual login before " + section, async ({ page }) => {
    await page.route(portalHome, route => route.fulfill({ contentType: "text/html; charset=utf-8", body:
      '<label onclick="document.querySelector(\'a\').hidden=false"><input type="checkbox">報備支援線上申請</label><a hidden href="/login">醫事人員</a>' }));
    await page.route("**/login", route => route.fulfill({ contentType: "text/html; charset=utf-8", body:
      '<label><input type="radio">健保卡登入(無卡)</label><input aria-label="人工驗證"><main></main>' }));
    const run = openSection(page, section);
    await expect(page.getByRole("radio")).toBeChecked();
    await expect(page.getByRole("textbox")).toBeEmpty();
    await page.getByRole("textbox").fill("fixture");
    await page.locator("main").evaluate(element => {
      element.innerHTML = '<button>其他</button><a href="#other">登錄</a>';
    });
    if (section !== "register") {
      await page.locator("main").evaluate((element, text) => {
        const button = document.createElement("button");
        button.textContent = text;
        button.onclick = () => location.hash = "target";
        element.append(button);
      }, sections[section]);
    }
    await run;
    await expect(page).toHaveURL(section === "register" ? /#other$/ : /#target$/);
  });
}

test("all intervals must be valid before filling", () => {
  const t = { startDate: "2027-02-28", endDate: "2027-02-28", startTime: "1730", endTime: "2130" };
  expect(() => validateVisits([{ name: "虛構機構", times: [t, { ...t, endDate: "2027-02-30" }] }])).toThrow();
  expect(() => validateVisits([{ name: "虛構機構", times: [t, { ...t, startTime: "2200" }] }])).toThrow();
});

test("home service takes priority over public links while a resource is still loading", async ({ page }) => {
  const steps: string[] = [];
  await page.route("**/slow-image", () => {});
  await page.route(portalHome, route => route.fulfill({ contentType: "text/html; charset=utf-8", body:
    '<img src="/slow-image"><a href="#wrong">案件查詢</a><label><input type="checkbox">報備支援線上申請</label><a href="/menu">醫事人員</a>' }));
  await page.route("**/menu", route => route.fulfill({ contentType: "text/html; charset=utf-8", body:
    '<a href="#target">案件查詢</a>' }));
  page.setDefaultTimeout(3000);
  await openSection(page, "case-query", 3000, step => steps.push(step));
  await expect(page).toHaveURL(/\/menu#target$/);
  expect(steps).toContain("點選「醫事人員」");
});
