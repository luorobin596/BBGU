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

const loginChoice = (page: Page) => page.getByRole("radio", { name: "健保卡登入(無卡)" });
const publicService = (page: Page) => page.locator("label").filter({ hasText: "報備支援線上申請", visible: true });

async function openPortalMenu(page: Page, loginTimeout: number, report: (step: string) => void) {
  report("開啟報備支援首頁");
  await page.goto("about:blank");
  await page.goto(portalHome, { waitUntil: "commit" });
  checkPortal(page);
  const service = publicService(page);
  const anyEntry = entry(page, /^(登錄|變更|註銷|案件查詢)$/);
  const login = loginChoice(page);
  report("辨識首頁的報備支援服務或登入入口");
  await service.or(anyEntry).or(login.filter({ visible: true })).first().waitFor();
  checkPortal(page);
  if (await service.count()) {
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
}

async function enterSection(page: Page, section: Section, report: (step: string) => void) {
  checkPortal(page);
  report("進入「" + sections[section] + "」");
  const target = entry(page, sections[section]);
  await target.waitFor();
  checkPortal(page);
  await target.click();
}

export async function openSection(page: Page, section: Section, loginTimeout = 600_000,
  report: (step: string) => void = () => {}) {
  await openPortalMenu(page, loginTimeout, report);
  await enterSection(page, section, report);
}

function isPublicHome(url: URL) {
  return url.pathname.replace(/\/$/, "").toLowerCase() === new URL(portalHome).pathname.toLowerCase();
}

// Reuse only entries observed after login, within the lifetime of this command.
export function createPortalNavigator() {
  let menu: URL | undefined;
  const destinations = new Map<Section, string>();
  return async (page: Page, section: Section, report: (step: string) => void = () => {}) => {
    if (!menu) {
      await openPortalMenu(page, 600_000, report);
      await entry(page, sections[section]).waitFor();
      checkPortal(page);
      const current = new URL(page.url());
      for (const key of Object.keys(sections) as Section[]) {
        const link = page.getByRole("link", { name: sections[key], exact: true }).filter({ visible: true });
        if (await link.count() !== 1 || await link.getAttribute("onclick")) continue;
        const href = await link.getAttribute("href");
        if (!href) continue;
        const target = URL.parse(href, current);
        if (target?.origin === current.origin && !isPublicHome(target) && target.pathname !== current.pathname)
          destinations.set(key, target.href);
      }
      menu = current;
      await enterSection(page, section, report);
      return;
    }

    const destination = destinations.get(section);
    if (!destination && isPublicHome(menu)) throw Error("portal_menu_unavailable");
    report("進入「" + sections[section] + "」");
    await page.goto(destination ?? menu.href, { waitUntil: "domcontentloaded" });
    checkPortal(page);
    if (await loginChoice(page).isVisible() || await publicService(page).isVisible()) throw Error("portal_login_required");
    if (!destination) await enterSection(page, section, () => {});
  };
}
