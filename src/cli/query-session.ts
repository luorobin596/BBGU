import { createPortalNavigator } from "../browser/portal.js";
import { openSession, SessionInUseError } from "../browser/session.js";
import { inspectQueryPage, readSupportIntervals } from "../browser/query.js";
import { CaseStore } from "../records/store.js";
import { executeQuery, type QueryRequest } from "../workflows/query-command.js";
import { describeQueryFailure } from "./query-failure.js";
import { querySummaryLines } from "./query-summary.js";
import { runRemoval, removalServices } from "./removal.js";
import { runRegisterLaunch } from "./register-launch.js";
import { runRegisterCommand } from "../workflows/register-command.js";
import { parseRegistration } from "../workflows/register.js";
import { registrationReporter } from "./register.js";

const services = { openSession, createPortalNavigator, inspectQueryPage, readSupportIntervals,
  createStore: () => new CaseStore() };

export class QuerySession {
  private current?: Awaited<ReturnType<typeof openSession>>;
  private readonly navigate: ReturnType<typeof createPortalNavigator>;
  private stopped = false;
  constructor(private readonly api = services) {
    this.navigate = api.createPortalNavigator();
  }
  get reusable() { return !!this.current && !this.stopped; }
  get closed() { return this.current?.closed; }

  async query(input: QueryRequest) {
    if (this.stopped) throw Error("closed_query_session");
    const store = this.api.createStore();
    let partial: import("../workflows/query-evidence.js").Evidence | undefined;
    let step = "同步本機案件進度";
    const trace = (next: string) => { step = next; console.error("目前步驟：" + step); };
    let searched = false;
    try {
      const result = await executeQuery(store, input, async filter => {
        if (!this.current) {
          step = "啟動專用視窗";
          this.current = await this.api.openSession();
          void this.current.closed.then(() => { this.stopped = true; });
        }
        const page = this.current.context.pages()[0];
        page.setDefaultTimeout(15_000);
        step = "進入案件查詢";
        try {
          await this.navigate(page, "case-query", trace);
          searched = true;
        } catch (error) {
          this.stopped = true;
          throw error;
        }
        const list = await this.api.inspectQueryPage(page, filter, trace);
        console.log(`本頁已讀取 ${list.cases.length} 筆，平台共 ${list.total} 筆。`);
        for (const line of querySummaryLines(list.cases)) console.log(line);
        return list;
      }, number => {
        trace("瀏覽案件並核對機構及實際起訖");
        return this.api.readSupportIntervals(this.current!.context.pages()[0], number);
      }, trace, snapshot => { partial = snapshot; });
      return { ...result, source: searched ? "portal" : "local" };
    } catch (error) {
      if (error instanceof Error && ["unexpected_origin", "portal_login_required", "portal_menu_unavailable"].includes(error.message))
        this.stopped = true;
      if (step === "啟動專用視窗") {
        if (error instanceof Error && error.message === "debug_enabled") throw error;
        return { status: "failed" as const, stage: step, reason: error instanceof SessionInUseError ? "專用視窗仍在使用" : "操作未完成" };
      }
      if (step === "同步本機案件進度" && error instanceof Error && ["invalid_query", "missing_query_key", "invalid_dates", "portal_date_limit", "case_download_unsupported"].includes(error.message)) throw error;
      return describeQueryFailure(step, error, partial);
    } finally { store.close(); }
  }

  async transfer(command: "register" | "cancel" | "change", input: unknown, requestId?: string) {
    if (!this.current || this.stopped) throw Error("closed_query_session");
    this.stopped = true;
    const session = this.current;
    const reuse = async () => session;
    if (command !== "register") {
      await runRemoval(command, input, reply => console.log(reply.status), requestId,
        { ...removalServices, openSession: reuse, createPortalNavigator: () => this.navigate });
    } else if (requestId) {
      await runRegisterLaunch(input, this.api.createStore, reuse, undefined, this.navigate);
    } else {
      const store = this.api.createStore();
      try {
        await runRegisterCommand(session.context, store, { input: parseRegistration(input) }, console.error,
          (_, step) => console.error("登錄停止於" + step), registrationReporter(), undefined, this.navigate);
      } finally { store.close(); }
    }
  }
}
