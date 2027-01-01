import type { BrowserContext, Page } from "playwright";
import { createPortalNavigator } from "../browser/portal.js";
import { inspectQueryPage, validateListQuery } from "../browser/query.js";
import { lookupRegisterCode, prepareRegister } from "../browser/register.js";
import type { CaseStore, Interval } from "../records/store.js";
import { registrationListEvidence } from "./case-query.js";
import type { RegistrationSearch } from "./check-shifts.js";
import { reconcileRegistration } from "./reconcile.js";
import { pendingRegistrationIds, resolveRegistration, runRegistration, type parseRegistration, type RegistrationResult } from "./register.js";

export type RegistrationCommand = { input: ReturnType<typeof parseRegistration> } |
  { localId: string; caseNumber?: string };

export async function checkRegistrationWithSessionInUse(store: CaseStore, command: RegistrationCommand) {
  if ("localId" in command) {
    const existing = store.read(command.localId);
    return existing?.category === "register" ? [{ localId: existing.localId,
      status: existing.state === "submitted" ? "submitted" : "pending_verification" }] : [];
  }
  const groups = await resolveRegistration(command.input, store, async () => { throw Error("unknown_clinic_code"); });
  return pendingRegistrationIds(store, groups).map(localId => ({ localId, status: "pending_verification" }));
}

export async function runRegisterCommand(context: BrowserContext, store: CaseStore, command: RegistrationCommand,
  report: (step: string) => void, failed: (error: unknown, step: string) => void,
  publish: (result: RegistrationResult) => void, launch?: { localId: string; reviewTimeout?: number; requireAll?: boolean; preserved?: readonly Interval[] },
  open = createPortalNavigator(), managed?: { control: Page; onPreview: (page: Page) => void }) {
  let closed = false;
  const markClosed = () => { closed = true; };
  context.once("close", markClosed);
  try {
    const control = managed?.control ?? context.pages()[0] ?? await context.newPage();
    control.setDefaultTimeout(15_000);
    const reportLogin = (step: string) => {
      if (step === "等待本人在 Chrome 完成登入驗證") report(step);
    };
    let reviewPage: Page | undefined;
    let interrupted = false;
    const search = async (query: RegistrationSearch, purpose: "preflight" | "reconcile") => {
      if (closed || control.isClosed()) throw Error("closed_registration_session");
      let step = "核對案件查詢範圍";
      try {
        const filter = { ...query, category: "register" as const };
        validateListQuery(filter);
        step = "開啟案件查詢";
        await open(control, "case-query", reportLogin);
        const result = await inspectQueryPage(control, filter, next => { step = next; });
        return registrationListEvidence(store, result, launch?.requireAll && purpose === "preflight" ? "reapply" : purpose);
      } catch (error) {
        if (error instanceof Error && ["portal_login_required", "portal_menu_unavailable", "unexpected_origin"].includes(error.message))
          interrupted = true;
        failed(error, step);
        throw error;
      }
    };
    const recover = (localId: string, caseNumber?: string) => {
      report("核對既有登錄結果");
      return reconcileRegistration(store, localId, query => search(query, "reconcile"), { caseNumber, markPending: true });
    };

    if ("localId" in command) {
      const status = await recover(command.localId, command.caseNumber);
      publish({ status, localId: command.localId, duplicates: [], overlaps: [], unverified: [] });
      return;
    }

    const groups = await resolveRegistration(command.input, store, async visit => {
      report("查找被支援機構代碼");
      let step = "開啟登錄頁查找機構";
      try {
        await open(control, "register", reportLogin);
        return await lookupRegisterCode(control, visit, next => { step = next; });
      } catch (error) {
        failed(error, step);
        throw Error("register_lookup_failed");
      }
    }, !launch, true);
    await runRegistration(store, groups, {
      search: query => {
        const dates = query.dates;
        report(dates ? `預查已申報與重疊時段（${dates.from} 至 ${dates.to}）` : "預查已申報與重疊時段");
        return search(query, "preflight");
      },
      recover,
      prepare: async visits => {
        let step = "開啟登錄頁";
        try {
          reviewPage = await context.newPage();
          managed?.onPreview(reviewPage);
          reviewPage.setDefaultTimeout(15_000);
          report("準備單筆登錄至預覽");
          await open(reviewPage, "register", reportLogin);
          return await prepareRegister(reviewPage, visits, next => { step = next; });
        } catch (error) {
          interrupted = true;
          failed(error, step);
          throw error;
        }
      },
      review: async () => {
        if (!reviewPage) return;
        const page = reviewPage;
        if (!page.isClosed()) {
          await page.waitForEvent("close", { timeout: launch?.reviewTimeout ?? 600_000 }).catch(() => {});
          // Keep the current form available and avoid opening another Register
          // application in the same portal session while it is still in use.
          if (!page.isClosed()) interrupted = true;
        }
      },
      interrupted: () => interrupted || closed || (launch !== undefined && control.isClosed()),
      report: publish,
      launchId: launch?.localId, requireAll: launch?.requireAll, preserved: launch?.preserved,
    });
  } finally { context.off("close", markClosed); }
}
