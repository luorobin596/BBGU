import { expect, test } from "@playwright/test";
import { prepareRegister } from "../src/browser/register";
import { registerPage } from "./fixtures/register-page.mjs";
import { portalHome } from "../src/browser/portal";

test.beforeEach(async ({ context }) => { await context.route("**/*", route => route.abort()); });

test("one preview includes multiple locations and their separate intervals", async ({ page }) => {
  page.setDefaultTimeout(2500);
  await page.route(portalHome, route => route.fulfill({ contentType: "text/html; charset=utf-8", body: registerPage }));
  await page.goto(portalHome);
  const time = (day: string) => ({
    startDate: "2027-12-" + day, endDate: "2027-12-" + day, startTime: "1730", endTime: "2130",
  });
  const steps: string[] = [];
  await expect(prepareRegister(page, [
    { name: "甲機構", code: "A", city: "台北市", district: "中正區", kind: "medical", times: [time("03"), time("05")] },
    { name: "乙機構", code: "B", city: "連江縣", kind: "other", times: [time("03")] },
  ], step => steps.push(step))).resolves.toBe("DEMO-001");
  expect(steps).toContain("輸入支援開始日期（機構 1/2，時段 2/2）");
  expect(steps.slice(-4)).toEqual(["讀取登錄案件編號", "進入送審前預覽", "核對預覽確認提示", "確認已到達人工預覽"]);
  await expect(page.getByRole("button", { name: "送審", exact: true })).toBeVisible();
  await expect(page.locator("pre")).toHaveText("甲機構 116/12/3 17:30 116/12/3 21:30 | 甲機構 116/12/5 17:30 116/12/5 21:30 | 乙機構 116/12/3 17:30 116/12/3 21:30");
  await page.reload();
  await page.locator(".select2-dropdown").evaluate(panel => {
    panel.insertAdjacentHTML("beforeend", '<div role="treeitem">甲機構(C)</div>');
    panel.querySelector("input")!.addEventListener("input", () => {
      panel.querySelector('[role="treeitem"]')!.textContent = "甲機構(A)";
    });
  });
  await expect(prepareRegister(page, [{ name: "甲機構", times: [time("03")] }]))
    .rejects.toThrow("ambiguous_clinic_codes");
  await expect(page.locator("#locations tr")).toHaveCount(0);
  await page.reload();
  await page.locator("#PRD_EDATE_HM").evaluate(el => el.addEventListener("change", () => {
    document.querySelector<HTMLInputElement>("#endDate")!.value = "116/12/13";
  }));
  await expect(prepareRegister(page, [{ name: "甲機構", code: "A", times: [time("03")] }]))
    .rejects.toThrow("date_selection_mismatch");
  await expect(page.locator("#times tr")).toHaveCount(0);
});

test("an ambiguous number still hands off the preview and an unconfirmed preview never returns a number", async ({ page }) => {
  page.setDefaultTimeout(2500);
  await page.route(portalHome, route => route.fulfill({ contentType: "text/html; charset=utf-8", body: registerPage }));
  const visits = [{ name: "甲機構", code: "A", times: [{
    startDate: "2027-12-03", endDate: "2027-12-03", startTime: "1730", endTime: "2130",
  }] }];
  await page.goto(portalHome);
  await page.locator("#SUP_ID").evaluate(el => el.after(el.cloneNode()));
  await expect(prepareRegister(page, visits)).resolves.toBeNull();
  await expect(page.getByRole("button", { name: "送審", exact: true })).toBeVisible();
  await page.reload();
  await page.evaluate(() => {
    document.querySelector<HTMLElement>("#preview")!.addEventListener("click", () => {
      document.querySelector<HTMLButtonElement>("p + button")!.onclick = () => document.querySelector("p")!.parentElement!.remove();
    });
  });
  await expect(prepareRegister(page, visits)).rejects.toThrow(/Timeout/);
});

test("only the known preview confirmation is actionable", async ({ page }) => {
  page.setDefaultTimeout(2500);
  let html = registerPage.replace("確定要送此筆支援資料？", "確定要正式送審？");
  await page.route(portalHome, route => route.fulfill({ contentType: "text/html; charset=utf-8", body: html }));
  const visits = [{ name: "甲機構", code: "A", times: [{
    startDate: "2027-12-03", endDate: "2027-12-03", startTime: "1730", endTime: "2130",
  }] }];
  await page.goto(portalHome);
  const steps: string[] = [];
  await expect(prepareRegister(page, visits, step => steps.push(step))).rejects.toThrow(/Timeout/);
  expect(steps.at(-1)).toBe("核對預覽確認提示");
  await expect(page.getByText("確定要正式送審？")).toBeVisible();
  html = registerPage.replace("</p><button>確定", "</p><button>確定</button><button>確定");
  await page.reload();
  await expect(prepareRegister(page, visits)).rejects.toThrow("ambiguous_preview_confirmation");
  await expect(page.getByText("確定要送此筆支援資料？")).toBeVisible();
});
