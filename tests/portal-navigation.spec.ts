import type { Page } from "playwright";
import { expect, test } from "@playwright/test";
import { createPortalNavigator, portalHome } from "../src/browser/portal";

const loginLabel = "健保卡登入(無卡)";
const registerUrl = new URL("/fixture/register", portalHome).href;
const queryUrl = new URL("/fixture/query", portalHome).href;

function portalFixture(menuUrl: string, menuRole = "link") {
  let authenticated = false;
  let loginPrompts = 0;
  const visits: string[] = [];
  const links = new Map([["登錄", registerUrl], ["案件查詢", queryUrl]]);

  function tab() {
    const state: { url: string; view: "blank" | "login" | "menu" | "section" } = { url: "about:blank", view: "blank" };
    class Locator {
      constructor(private readonly names: string[]) {}
      or(other: Locator) { return new Locator([...this.names, ...other.names]); }
      filter() { return this; }
      first() { return this; }
      private visible() {
        return this.names.filter(name => state.view === "menu" ? links.has(name) : state.view === "login" && name === loginLabel);
      }
      async isVisible() { return this.visible().length > 0; }
      async count() { return this.visible().length; }
      async waitFor() { if (!await this.isVisible()) throw Error("fixture_missing_control"); }
      async getAttribute(name: string) { return name === "href" ? links.get(this.visible()[0]) ?? null : null; }
      async check() {
        await this.waitFor();
        loginPrompts++;
        authenticated = true;
        state.url = menuUrl;
        state.view = "menu";
      }
      async click() { await page.goto(links.get(this.visible()[0])!); }
    }
    const page = {
      url: () => state.url,
      goto: async (url: string) => {
        visits.push(url);
        state.url = url;
        state.view = url === "about:blank" ? "blank" : url === portalHome || !authenticated ? "login" :
          url === menuUrl ? "menu" : "section";
      },
      locator: () => new Locator([]),
      getByRole: (role: string, { name }: { name: string | RegExp }) => new Locator(role === menuRole
        ? [...links.keys()].filter(label => typeof name === "string" ? label === name : name.test(label))
        : role === "radio" ? [loginLabel] : []),
    };
    return page as unknown as Page;
  }
  return { tab, visits, loginPrompts: () => loginPrompts, expire: () => { authenticated = false; } };
}

for (const menuUrl of [new URL("/fixture/menu", portalHome).href, portalHome]) {
  test("a workflow reuses the authenticated portal entry from " + new URL(menuUrl).pathname, async () => {
    const portal = portalFixture(menuUrl);
    const open = createPortalNavigator();
    const control = portal.tab();
    const preview = portal.tab();
    await open(control, "register");
    await open(control, "case-query");
    await open(control, "case-query");
    await open(preview, "register");
    expect(control.url()).toBe(queryUrl);
    expect(preview.url()).toBe(registerUrl);
    expect(portal.loginPrompts()).toBe(1);
    expect(portal.visits.filter(url => url === portalHome)).toHaveLength(1);
  });
}

test("button-only entries can be clicked again from a distinct authenticated menu", async () => {
  const menu = new URL("/fixture/menu", portalHome).href;
  const portal = portalFixture(menu, "button");
  const open = createPortalNavigator();
  const control = portal.tab();
  await open(control, "register");
  await open(control, "case-query");
  expect(portal.visits).toEqual(["about:blank", portalHome, registerUrl, menu, queryUrl]);
  expect(portal.loginPrompts()).toBe(1);
});

test("an expired session stops the section switch without starting a second login", async () => {
  const portal = portalFixture(new URL("/fixture/menu", portalHome).href);
  const open = createPortalNavigator();
  const control = portal.tab();
  await open(control, "register");
  portal.expire();
  await expect(open(control, "case-query")).rejects.toThrow("portal_login_required");
  expect(portal.loginPrompts()).toBe(1);
  expect(portal.visits.filter(url => url === portalHome)).toHaveLength(1);
});
