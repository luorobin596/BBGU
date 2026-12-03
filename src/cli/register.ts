import type { BrowserContext, Page } from "playwright";
import { openSection } from "../browser/portal.js";
import { inspectQueryPage } from "../browser/query.js";
import { lookupRegisterCode, prepareRegister } from "../browser/register.js";
import type { CaseStore, Interval } from "../records/store.js";
import { registrationListEvidence } from "../workflows/case-query.js";
import type { SearchRegistrations } from "../workflows/check-shifts.js";
import { reconcileRegistration } from "../workflows/reconcile.js";
import { pendingRegistrationIds, resolveRegistration, runRegistration, type parseRegistration } from "../workflows/register.js";

type RegistrationCommand = { input: ReturnType<typeof parseRegistration> } |
  { localId: string; caseNumber?: string };

export async function checkRegistrationWithProfileInUse(store: CaseStore, command: RegistrationCommand) {
  if ("localId" in command) {
    const existing = store.read(command.localId);
    return existing?.category === "register" ? [{ localId: existing.localId,
      status: existing.state === "submitted" ? "submitted" : "pending_verification" }] : [];
  }
  const groups = await resolveRegistration(command.input, store, async () => { throw Error("unknown_clinic_code"); });
  return pendingRegistrationIds(store, groups).map(localId => ({ localId, status: "pending_verification" }));
}

function listShifts(label: string, intervals: Interval[]) {
  for (const shift of intervals) console.log(`${label}｜${shift.institutionCode}｜${shift.startAt} – ${shift.endAt}`);
}

export async function runRegisterCommand(context: BrowserContext, store: CaseStore, command: RegistrationCommand,
  report: (step: string) => void, failed: (error: unknown, step: string) => void) {
  let closed = false;
  context.once("close", () => { closed = true; });
  const control = context.pages()[0] ?? await context.newPage();
  control.setDefaultTimeout(15_000);
  let reviewPage: Page | undefined;
  let interrupted = false;
  const reportedPreviews = new Set<string>();
  const search: SearchRegistrations = async query => {
    if (closed || control.isClosed()) throw Error("closed_registration_session");
    await openSection(control, "case-query", 600_000, step => {
      if (step.includes("完成登入")) report(step);
    });
    const result = await inspectQueryPage(control, { ...query, category: "register" });
    return registrationListEvidence(store, result);
  };
  const recover = (localId: string) => reconcileRegistration(store, localId, search, { markPending: true });

  if ("localId" in command) {
    const status = await reconcileRegistration(store, command.localId, search, {
      caseNumber: command.caseNumber, markPending: true,
    });
    console.log(`${status}｜${command.localId}`);
    return;
  }

  const groups = await resolveRegistration(command.input, store, async visit => {
    report("查找被支援機構代碼");
    await openSection(control, "register", undefined, report);
    let step = "辨識機構候選";
    try {
      return await lookupRegisterCode(control, visit, next => { step = next; });
    } catch (error) {
      failed(error, step);
      throw Error("register_lookup_failed");
    }
  });
  await runRegistration(store, groups, {
    search,
    recover,
    prepare: async visits => {
      let step = "開啟登錄頁";
      try {
        reviewPage = await context.newPage();
        reviewPage.setDefaultTimeout(15_000);
        await openSection(reviewPage, "register", undefined, report);
        report("準備單筆登錄至預覽");
        await prepareRegister(reviewPage, visits, next => { step = next; });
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
        await page.waitForEvent("close", { timeout: 600_000 }).catch(() => {});
        // Keep the current form available and avoid opening another Register
        // application in the same portal session while it is still in use.
        if (!page.isClosed()) interrupted = true;
      }
    },
    interrupted: () => interrupted || closed,
    report: result => {
      console.log(result.localId ? `${result.status}｜${result.localId}` : result.status);
      // Preview and outcome refer to the same decision; show shifts on the preview only.
      if (result.localId && reportedPreviews.has(result.localId)) return;
      if (result.localId && result.status === "ready_for_review") reportedPreviews.add(result.localId);
      listShifts("重複略過", result.duplicates);
      listShifts("部分重疊，請核對", result.overlaps);
      listShifts("查詢證據不足，待確認", result.unverified);
    },
  });
}
