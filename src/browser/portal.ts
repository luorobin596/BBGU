import type { Page } from "playwright";

export const portalHome = "https://euservice.mohw.gov.tw/Home/Index";
export const sections = {
  register: "登錄", change: "變更", cancel: "註銷", "case-query": "案件查詢",
} as const;
export type Section = keyof typeof sections;

export function checkPortal(page: Page) {
  if (new URL(page.url()).origin !== new URL(portalHome).origin) throw Error("unexpected_origin");
}

function entry(page: Page, name: string | RegExp) {
  const options = { name, exact: true };
  return page.getByRole("link", options).or(page.getByRole("button", options)).filter({ visible: true });
}

export async function openSection(page: Page, section: Section, loginTimeout = 600_000) {
  await page.goto("about:blank");
  await page.goto(portalHome);
  checkPortal(page);
  const anyEntry = entry(page, /^(登錄|變更|註銷|案件查詢)$/);
  if (!(await anyEntry.count())) {
    await page.locator("label").filter({ hasText: "報備支援線上申請" }).click();
    await page.locator("label").filter({ hasText: "報備支援線上申請" }).check();
    checkPortal(page);
    await page.getByRole("link", { name: "醫事人員", exact: true }).click();
    checkPortal(page);
    await page.getByRole("radio", { name: "健保卡登入(無卡)" }).check();
    await anyEntry.first().waitFor({ timeout: loginTimeout });
  }
  checkPortal(page);
  const target = entry(page, sections[section]);
  await target.waitFor();
  checkPortal(page);
  await target.click();
}
