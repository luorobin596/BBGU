import { CaseStore } from "../records/store.js";
import { executeQuery, type QueryRequest } from "../workflows/query-command.js";
import { inspectQueryPage, readSupportIntervals } from "../browser/query.js";
import { parseRegistration, registrationDetails } from "../workflows/register.js";
import { checkKnownInstitutions } from "../workflows/institution-resolution.js";
import { parseLaunchInput } from "../workflows/register-launch-input.js";
import { runRegisterCommand } from "../workflows/register-command.js";
import { runRemoval, removalServices } from "../cli/removal.js";
import { describeQueryFailure } from "../cli/query-failure.js";
import type { Handler, Reply } from "./protocol.js";
import type { ManagedBrowser } from "./browser.js";

type Work = Awaited<ReturnType<ManagedBrowser["acquire"]>>;
const needsPortal = new Error("needs_portal");

// Local answers never need an endpoint, operation lock or login check.
export async function queryCases(input: QueryRequest, browser?: ManagedBrowser,
  createStore = () => new CaseStore()) {
  let work: Work | undefined;
  let partial: import("../workflows/query-evidence.js").Evidence | undefined;
  let step = "同步本機案件進度";
  const report = (value: string) => { step = value; };
  const store = createStore();
  try {
    const result = await executeQuery(store, input, async filter => {
      if (!browser) throw needsPortal;
      step = "登入及導覽";
      work ??= await browser.acquire();
      const page = work.session.control;
      page.setDefaultTimeout(15_000);
      await work.navigate(page, "case-query", report);
      return inspectQueryPage(page, filter, report);
    }, number => {
      step = "瀏覽案件並核對機構及實際起訖";
      return readSupportIntervals(work!.session.control, number);
    }, report, snapshot => { partial = snapshot; });
    return { ...result, source: work ? "portal" : "local" };
  } catch (error) {
    if (error === needsPortal) return;
    return describeQueryFailure(step, error, partial);
  } finally { store.close(); }
}

export function handler(browser: ManagedBrowser, createStore = () => new CaseStore(), services = removalServices): Handler {
  return async ({ operation, id }, publish) => {
    if (!browser.available) return { status: "session_closed" };
    if (browser.busy) return { status: "session_busy" };
    const { command, input } = operation;
    if (command === "status") return { status: browser.active ? "window_open" : "idle" };
    if (command === "case-query") return await queryCases(input, browser, createStore) ?? { status: "needs_verification" };
    if (command === "cancel" || command === "change") {
      let work: Work | undefined;
      let result: Reply = { status: "pending_verification" };
      await runRemoval(command, input, value => { result = value; }, id, {
        ...services, createStore,
        openSession: async () => (work ??= await browser.acquire()).session,
        createPortalNavigator: () => (...args) => work!.navigate(...args),
      }, {
        accepted: () => publish({ status: "accepted", requestId: id }),
        preview: browser.hold,
        confirm: page => page ? browser.hold(page) : browser.release(work!.session.control),
      });
      return result;
    }
    const store = createStore();
    try {
      const groups = command === "register" ? parseLaunchInput(JSON.parse(input.input)).groups : parseRegistration(input);
      checkKnownInstitutions(store, groups.flat());
      registrationDetails(parseRegistration({ groups }), store);
      if (command === "register") {
        if (!store.registerLaunches.accept(input)) return { status: "request_closed" };
        publish({ status: "accepted", localId: id });
      }
      const stopped = (_error?: unknown, stage?: string) => {
        if (command === "register") store.registerLaunches.recordWorkflowStop(id, stage);
      };
      try {
        const { session, navigate } = await browser.acquire();
        let result: Reply = { status: "pending_verification" };
        const results: Reply[] = [];
        await runRegisterCommand(session.context, store, { input: groups }, () => {}, stopped, row => {
          result = { status: row.status, localId: row.localId };
          if (command === "cli-register") results.push({ ...row });
        }, command === "register" ? { localId: id } : undefined, navigate,
        { control: session.control, onPreview: browser.hold });
        return results.length ? { ...result, results } : result;
      } catch (error) { stopped(); throw error; }
    } finally { store.close(); }
  };
}
