import { join } from "node:path";
import type { BrowserContext, Page } from "playwright";
import { CaseStore } from "../records/store.js";
import { demoInput, demoQuery } from "./acceptance.js";
import type { ManagedBrowser } from "./browser.js";
import type { Handler } from "./protocol.js";

const address = "https://bbgu.invalid/acceptance";
export const testMarker = "BBGU_FIXTURE_42_";
const html = `<!doctype html><meta charset="utf-8"><title>BBGU 離線驗收</title>
<style>body{font:20px system-ui;margin:10vh auto;width:80%;color:#14353b}button{font:inherit;padding:12px}</style>
<h1>BBGU 離線驗收</h1><p>僅使用虛構資料。請勿輸入帳號、密碼或案件資訊。</p>
<button id="login">模擬登入</button><p id="result" hidden>虛構案件 DEMO-001　審核中</p>
<input hidden id="dummy"><script>
const prefix = "${testMarker}";
function display() {
  document.querySelector("#login").hidden = true;
  document.querySelector("#result").hidden = false;
  document.querySelector("#dummy").value = prefix + "FORM";
}
if (localStorage.getItem("fixture") === prefix + "LOCAL") display();
document.querySelector("#login").onclick = async () => {
  document.cookie = prefix + "COOKIE=synthetic; Secure; SameSite=Strict";
  localStorage.setItem("fixture", prefix + "LOCAL");
  sessionStorage.setItem("fixture", prefix + "SESSION");
  const cache = await caches.open("fixture");
  await cache.put("/fixture", new Response(prefix + "CACHE"));
  display();
};
</script>`;

export async function offlinePage(page: Page) {
  await page.goto(address, { waitUntil: "domcontentloaded" });
  if (page.url() !== address) throw Error("unexpected_origin");
  await page.locator("#result").waitFor({ state: "visible", timeout: 600_000 });
  if (page.url() !== address) throw Error("unexpected_origin");
}

export async function isolate(context: BrowserContext) {
  await context.setOffline(true);
  await context.route("**/*", route => {
    const req = route.request();
    return req.url() === address && req.method() === "GET" && req.isNavigationRequest()
      ? route.fulfill({ contentType: "text/html; charset=utf-8", body: html })
      : route.abort();
  });
}

export function offlineHandler(browser: ManagedBrowser, directory: string): Handler {
  return async ({ operation }) => {
    if (!browser.available) return { status: "session_closed" };
    if (browser.busy) return { status: "session_busy" };
    if (operation.command === "status") return { status: browser.active ? "window_open" : "idle" };
    if (operation.command !== "case-query" || !demoInput.safeParse(operation.input).success)
      return { status: "offline_only" };
    const reused = browser.active;
    const { session } = await browser.acquire();
    if (!reused) {
      try { await offlinePage(session.control); }
      catch (error) { browser.hold(session.control); throw error; }
    }
    const store = new CaseStore(join(directory, "cases.sqlite"));
    try {
      const progress = "審核中", submittedDate = "2026-12-01";
      const localId = store.findByNumber(demoQuery.caseNumber)?.localId ?? store.syncSubmitted({
        category: "register", caseNumber: demoQuery.caseNumber, progress, submittedDate,
        actual: [{ institutionCode: "DEMO", startAt: "2026-12-28T08:00", endAt: "2026-12-28T12:00" }],
      });
      return { status: "ok", source: "offline", reused, cases: [{ localId, progress, submittedDate }] };
    } finally { store.close(); }
  };
}
