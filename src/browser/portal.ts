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

export async function openSection(page: Page, section: Section, loginTimeout = 600_000,
  report: (step: string) => void = () => {}) {
  report("開啟報備支援首頁");
  await page.goto("about:blank");
  await page.goto(portalHome, { waitUntil: "commit" });
  checkPortal(page);
  const service = page.locator("label").filter({ hasText: "報備支援線上申請" });
  const anyEntry = entry(page, /^(登錄|變更|註銷|案件查詢)$/);
  const login = page.getByRole("radio", { name: "健保卡登入(無卡)" });
  report("辨識首頁的報備支援服務或登入入口");
  await service.filter({ visible: true }).or(anyEntry).or(login.filter({ visible: true })).first().waitFor();
  checkPortal(page);
  if (await service.filter({ visible: true }).count()) {
    report("點選「報備支援線上申請」");
    await service.click();
    report("勾選「報備支援線上申請」");
    await service.check();
    checkPortal(page);
    report("點選「醫事人員」");
    await page.getByRole("link", { name: "醫事人員", exact: true }).click();
    report("辨識登入方式或已登入的案件入口");
    await login.filter({ visible: true }).or(anyEntry).first().waitFor();
  }
  if (await login.isVisible()) {
    checkPortal(page);
    report("選取「健保卡登入(無卡)」");
    await login.check();
    report("等待本人在 Chrome 完成登入驗證");
    await anyEntry.first().waitFor({ timeout: loginTimeout });
  }
  checkPortal(page);
  report("進入「" + sections[section] + "」");
  const target = entry(page, sections[section]);
  await target.waitFor();
  checkPortal(page);
  await target.click();
}
