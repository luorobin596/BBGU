import type { Page, Response, Route } from "playwright";
import { checkPortal, createPortalNavigator, portalHome } from "../browser/portal.js";
import { openSession } from "../browser/session.js";

type Session = Awaited<ReturnType<typeof openSession>>;
type Navigate = ReturnType<typeof createPortalNavigator>;
const origin = new URL(portalHome).origin;

// A new page and request routing disable reuse of an old DOM or HTTP cache.
export async function verifyPage(page: Page, navigate: Navigate) {
  let fresh = false;
  let invalid = false;
  const guard = async (route: Route) => {
    const request = route.request();
    if (request.isNavigationRequest() &&
        (new URL(request.url()).origin !== origin || request.method() !== "GET")) {
      invalid = true;
      return route.abort();
    }
    await route.continue();
  };
  const observe = (response: Response) => {
    const req = response.request();
    if (!req.isNavigationRequest()) return;
    try { if (req.frame() !== page.mainFrame()) return; }
    catch { invalid = true; return; }
    for (let current: typeof req | null = req; current; current = current.redirectedFrom()) {
      if (new URL(current.url()).origin !== origin) invalid = true;
    }
    fresh = response.ok() && !response.fromServiceWorker();
  };
  await page.route("**/*", guard);
  page.on("response", observe);
  try {
    await navigate(page, "case-query");
    checkPortal(page);
    const form = page.locator("#main_form").filter({ visible: true });
    await form.waitFor();
    await page.locator("select#SearchType").filter({ visible: true }).waitFor();
    await form.getByRole("radio", { name: "未送審", exact: true }).waitFor();
    checkPortal(page);
    if (!fresh || invalid) throw Error("unverified_portal");
  } catch (error) {
    if (invalid) throw Error("unexpected_origin");
    throw error;
  } finally {
    page.off("response", observe);
    await page.unroute("**/*", guard);
  }
}

export class ManagedBrowser {
  private current?: Session;
  private navigate: Navigate;
  private held = new Set<Page>();
  private ended = false;
  constructor(private readonly finish: () => void,
    private readonly launch = openSession, private readonly navigator = createPortalNavigator,
    private readonly verify = verifyPage) {
    this.navigate = navigator();
  }
  get available() {
    return !this.ended && (!this.current || this.current.connected() &&
      this.current.context.pages().some(page => !page.isClosed()));
  }
  get active() { return !!this.current; }
  get busy() { return [...this.held].some(page => !page.isClosed()); }
  hold = (page: Page) => {
    if (this.held.has(page) || page.isClosed()) return;
    this.held.add(page);
    page.once("close", () => this.held.delete(page));
  };
  release(page: Page) { this.held.delete(page); }

  async acquire() {
    if (this.ended || this.busy) throw Error("session_busy");
    if (!this.current) {
      this.current = await this.launch();
      void this.current.closed.then(() => {
        this.ended = true;
        this.held.clear();
        this.finish();
      });
      const navigate: Navigate = async (...args) => {
        try { await this.navigate(...args); }
        catch (error) { this.hold(args[0]); throw error; }
      };
      return { session: this.current, navigate };
    }
    const { context, connected } = this.current;
    if (!connected() || !context.pages().some(page => !page.isClosed())) throw Error("session_disconnected");
    const control = await context.newPage();
    control.setDefaultTimeout(15_000);
    try {
      await this.verify(control, this.navigate);
    } catch (error) {
      if (!(error instanceof Error && error.message === "portal_login_required")) {
        this.hold(control);
        throw error;
      }
      // Rebuild cached navigation only before the new operation has started.
      this.navigate = this.navigator();
      try {
        await this.navigate(control, "case-query");
        await this.verify(control, this.navigate);
      } catch (failure) { this.hold(control); throw failure; }
    }
    let fresh = true;
    const navigate: Navigate = async (page, section, report) => {
      if (fresh && page === control && section === "case-query") {
        fresh = false;
        checkPortal(page);
        return;
      }
      fresh = false;
      try { await this.navigate(page, section, report); }
      catch (error) { this.hold(page); throw error; }
    };
    return { session: { ...this.current, control }, navigate };
  }
}
