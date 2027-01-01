import { executeQuery } from "../src/workflows/query-command";
import { runRemoval } from "../src/cli/removal";
import { parseRemoval } from "../src/workflows/removal-input";
import { runRegistration } from "../src/workflows/register";
import { callRemoval, removalTools } from "../src/mcp/tools/removal";

import { expect, test } from "@playwright/test";
import { prepareCancellation, verifyCancellation } from "../src/workflows/cancel";
import { prepareChange } from "../src/workflows/change";
import { locateCancellationTarget, verifyRemovalResult } from "../src/workflows/cancellation-target";
import { CaseStore } from "../src/records/store";

const intervals = [1, 2, 3, 4, 5].map(day => ({
  institutionCode: "DEMO", startAt: `2027-01-0${day}T09:00`, endAt: `2027-01-0${day}T12:00`,
}));
const selection = { caseNumber: "DEMO" };
const original = { ...selection, localId: "local", intervals };
for (const progress of ["未送審", "審核中", "已核准"]) {
  test(progress + " routes both cancellation and reapplication", async () => {
    const find = async () => [{ ...original, progress }];
    const result = await prepareCancellation(selection, { find, handoff: async () => true });
    const locked = progress === "已核准";
    const action = progress === "未送審" ? "delete" : "withdraw";
    if (locked) expect(result.status).toBe("approved_locked");
    else {
      if (result.status !== "ready_for_review") throw Error("missing handoff");
      expect(result.plan).toMatchObject({ action, affected: intervals });
      expect(verifyCancellation(result.plan, { caseNumber: "OTHER", outcome: "deleted" }).status).toBe("pending_verification");
      expect(verifyCancellation(result.plan, { ...selection, outcome: "abandoned" }).status).toBe("abandoned");
    }
    for (const replacement of [{ ...intervals[0], endAt: "2027-01-01T14:00" }, { ...intervals[0], institutionCode: "NEW" }]) {
      const changes = [{ original: intervals[0], replacement }];
      const calls: unknown[] = [];
      const changed = await prepareChange(selection, changes, {
        find, cancellation: async plan => {
          calls.push(plan.action);
          return { ...selection, outcome: action === "delete" ? "deleted" : "withdrawn" };
        },
        prepareRegistration: async shifts => { calls.push(shifts); return true; },
      });
      expect(changed.status).toBe(locked ? "approved_locked" : "ready_for_review");
      expect(calls).toEqual(locked ? [] : [action, [replacement, ...intervals.slice(1)]]);
      const unknown = await prepareChange(selection, changes, { find, cancellation: async () => undefined,
        prepareRegistration: async () => { calls.push("unexpected"); return true; } });
      expect(unknown.status).toBe(locked ? "approved_locked" : "pending_verification");
      expect(calls).not.toContain("unexpected");
    }
  });
}

test("review miss checks approval alone for the same number and saves verified progress", async ({}, info) => {
  const store = new CaseStore(info.outputPath("cases.sqlite"));
  try {
    const id = store.syncSubmitted({ ...selection, category: "register", actual: intervals, progress: "審核中", submittedDate: "2026-12-01" });
    const calls: unknown[] = [];
    const result = await locateCancellationTarget(store, { localId: id }, async query => {
      calls.push([query.caseNumber, query.progress]);
      return query.progress[0] === "審核中" ? { total: 0, cases: [] } :
        { total: 1, cases: [{ ...selection, progress: "已核准", rocSubmittedDate: "1151201" }] };
    });
    expect(calls).toEqual([["DEMO", ["審核中"]], ["DEMO", ["已核准"]]]);
    expect(result).toMatchObject({ status: "approved_locked",
      summary: { localId: id, progress: "已核准", submittedDate: "2026-12-01" } });
    expect(store.read(id)?.progress).toBe("已核准");
  } finally { store.close(); }
});

test("reports bind to a previewed group and preserve unknown official metadata", async ({}, info) => {
  const store = new CaseStore(info.outputPath("cases.sqlite"));
  try {
    const grant = store.registerLaunches.begin("launch", "demo", Date.now() + 60000)!;
    store.registerLaunches.accept(grant);
    const id = store.prepare("register", intervals);
    store.registerLaunches.link("launch", 0, id);
    expect(store.reportRegistration("launch", 1, "審核中").status).toBe("needs_verification");
    store.mark(id, "ready_for_review");
    expect(store.reportRegistration("launch", 2, "未送審").status).toBe("needs_verification");
    for (const progress of ["未送審", "審核中"] as const) {
      expect(store.reportRegistration("launch", 1, progress).status).toBe("recorded");
      expect(store.read(id)).toMatchObject({ progress, caseNumber: null, submittedDate: null, actual: [] });
    }
    expect(store.reportRegistration("launch", 1, "未送審").status).toBe("needs_verification");
  } finally { store.close(); }
});

test("a reported registration needs matching detail before an approval found by date can be linked", async ({}, info) => {
  const store = new CaseStore(info.outputPath("cases.sqlite"), () => new Date("2026-12-01T00:00:00Z"));
  try {
    const grant = store.registerLaunches.begin("launch", "demo", Date.now() + 60000)!;
    store.registerLaunches.accept(grant);
    const localId = store.prepare("register", intervals);
    store.registerLaunches.link("launch", 0, localId);
    store.mark(localId, "ready_for_review");
    store.reportRegistration("launch", 1, "審核中");
    const calls: string[][] = [];
    const search = async ({ progress }: { progress: string[] }) => {
      calls.push(progress);
      return progress[0] === "審核中" ? { total: 0, cases: [] } :
        { total: 1, cases: [{ ...selection, progress: "已核准", rocSubmittedDate: "1151201" }] };
    };
    const uncertain = await locateCancellationTarget(store, { localId }, search, async () => intervals.slice(1));
    expect(uncertain.status).toBe("needs_confirmation");
    expect(store.read(localId)).toMatchObject({ progress: "審核中", caseNumber: null });
    const result = await locateCancellationTarget(store, { localId }, search, async () => intervals);
    expect(calls).toEqual([["審核中"], ["已核准"], ["審核中"], ["已核准"]]);
    expect(result).toMatchObject({ status: "approved_locked", summary: { localId, progress: "已核准" } });
    expect(store.read(localId)).toMatchObject({ ...selection, progress: "已核准", actual: intervals });
  } finally { store.close(); }
});

test("removal rechecks one status at a time and never assumes withdrawal from an empty list", async ({}, info) => {
  const store = new CaseStore(info.outputPath("cases.sqlite"));
  try {
    const id = store.syncSubmitted({ ...selection, category: "register", actual: intervals, progress: "審核中", submittedDate: "2026-12-01" });
    for (const found of ["", "申請撤案", "已核准"]) {
      const filters: string[][] = [];
      const result = await verifyRemovalResult(store, "DEMO", "審核中", async query => {
        expect(query.caseNumber).toBe("DEMO");
        filters.push(query.progress);
        return query.progress[0] === found ? { total: 1, cases: [{ ...selection, progress: found, rocSubmittedDate: "1151201" }] }
          : { total: 0, cases: [] };
      });
      expect(filters).toEqual([["審核中"], ["已核准"], ...(found === "已核准" ? [] : [["申請撤案"]])]);
      expect(result).toBe(found === "已核准" ? "approved_locked" : found ? "withdrawn" : "pending_verification");
    }
    expect(store.read(id)?.progress).toBe("已核准");
    expect(() => store.recordRemoval(id, "DEMO", "審核中")).toThrow();
  } finally { store.close(); }
});

test("deleted drafts are excluded from future selection and receipts survive reopening", async ({}, info) => {
  const file = info.outputPath("cases.sqlite");
  const store = new CaseStore(file);
  try {
    const id = store.syncDraft({ ...selection, category: "register" }, intervals);
    store.beginRemoval("request");
    expect(await verifyRemovalResult(store, "DEMO", "未送審", async () => ({ total: 0, cases: [] }))).toBe("deleted");
    store.recordRemoval(id, "DEMO", "未送審");
    expect(store.matchingRegistrations(selection)).toEqual([]);
    store.updateRemoval("request", "registration_preview", "launch");
  } finally { store.close(); }
  const reopened = new CaseStore(file);
  try {
    expect(reopened.removalResult("request")).toEqual({ status: "registration_preview", launchId: "launch" });
  } finally { reopened.close(); }
});

test("MCP and CLI reject malformed changes and never launch when declined", async ({}, info) => {
  const input = { ...selection, progress: "未送審", changes: [{ original: intervals[0],
    replacement: { code: "DEMO", name: "測試機構", times: [
      { startDate: "2027-01-01", endDate: "2027-01-01", startTime: "1000", endTime: "1300" }] } }] };
  expect(parseRemoval("change", input).changes).toEqual(input.changes);
  expect(() => parseRemoval("change", { ...input, progress: "已核准" })).toThrow();
  expect(() => parseRemoval("cancel", input)).toThrow();
  expect(removalTools.map(tool => tool.name)).toContain("bbgu_change");
  const server = { elicitInput: async () => ({ action: "decline" }) };
  const reply = await callRemoval(server as never, true, "bbgu_change", input, 1, new AbortController().signal,
    () => new CaseStore(info.outputPath("cases.sqlite")));
  expect(JSON.stringify(reply)).toContain("not_applied");
});

test("reapplication cannot silently lose an unchanged shift on overlap", async ({}, info) => {
  const store = new CaseStore(info.outputPath("cases.sqlite"));
  try {
    let prepared = false;
    const [result] = await runRegistration(store, [[{ name: "測試機構", code: "DEMO",
      times: ["2027-01-01", "2027-01-02"].map(day => ({ startDate: day, endDate: day, startTime: "0900", endTime: "1200" })) }]], {
      requireAll: true, prepare: async () => { prepared = true; return null; },
      search: async () => ({ complete: true, cases: [{ ...selection, progress: "已核准", submittedDate: "2026-12-01", actual: [intervals[0]] }] }),
    });
    expect(result.duplicates).toEqual([intervals[0]]);
    expect(prepared).toBe(false);
  } finally { store.close(); }
});

for (const source of ["native", "user", "platform", "stopped"] as const)
test("CLI change keeps one context and re-registers only after verified removal: " + source, async ({}, info) => {
  const file = info.outputPath("cases.sqlite");
  const store = new CaseStore(file);
  store.saveInstitution({ code: "DEMO", name: "測試機構", aliases: [], city: "臺北市", district: "中正區", category: "醫事機構" });
  const localId = source === "native" ? store.prepare("register", intervals)
    : store.adoptCase({ ...selection, progress: "未送審", submittedDate: null }, intervals,
      intervals.map(() => "測試機構"), source === "stopped" ? "user" : source);
  if (source === "native") {
    store.recordPreview(localId, selection.caseNumber);
    store.mark(localId, "pending_verification");
  }
  const checked = await executeQuery(store, { category: "register", ...selection, intent: "status" },
    async () => ({ total: 1, cases: [{ ...selection, progress: "未送審", rocSubmittedDate: null }] }), async () => []);
  expect(checked).toMatchObject({ status: "ok", cases: [{ localId, progressVerified: true }] });
  store.close();
  let sessions = 0;
  let confirmed = false;
  const page = { setDefaultTimeout() {}, getByRole: () => ({ count: async () => 0 }) };
  const context = { pages: () => [page] };
  const open = async () => {};
  const results: { status: string; launchId?: string }[] = [];
  const target = source === "user"
    ? { code: "NEW", name: "乙診所", city: "臺中市", district: "西區", kind: "medical" }
    : { code: "DEMO", name: "測試機構" };
  await runRemoval("change", { localId,
    originalLocations: intervals.map(interval => ({ interval, location: {
      code: "DEMO", name: "測試機構", city: "臺北市", district: "中正區", kind: "medical",
    } })),
    changes: [{ original: intervals[0],
    replacement: { ...target, times: [
      { startDate: "2027-01-01", endDate: "2027-01-01", startTime: "1000", endTime: "1300" }] } }] },
    reply => results.push(reply), "change-request", {
      createStore: () => new CaseStore(file),
      openSession: async () => { sessions++; return { context, closed: Promise.resolve() } as never; },
      createPortalNavigator: () => open,
      inspectQueryPage: async () => confirmed ? { total: 0, cases: [] } :
        { total: 1, cases: [{ ...selection, progress: "未送審", rocSubmittedDate: null }] },
      readSupportIntervals: async () => [],
      handoffRemoval: async (_, plan, names, label) => {
        expect(plan.action).toBe("delete");
        expect(plan.affected).toEqual(intervals);
        if (source === "user") {
          expect(label).toBe("本人核實");
          expect(names).toEqual(intervals.map(() => "測試機構"));
        }
      },
      waitForRemoval: async () => { confirmed = true; return true; },
      runRegisterCommand: async (session, records, command, _report, _failed, publish, launch, navigator) => {
        if (source === "stopped") return _failed(Error("sensitive"), "篩選被支援機構（1/1）");
        expect(session).toBe(context);
        expect(navigator).toBe(open);
        expect(launch?.requireAll).toBe(true);
        if (!("input" in command)) throw Error("missing_input");
        expect(command.input[0]).toHaveLength(5);
        expect(command.input[0][0]).toMatchObject(target);
        expect(command.input[0][4]).toMatchObject({ code: "DEMO", city: "臺北市", district: "中正區", kind: "medical" });
        expect(command.input[0][0].times[0]).toMatchObject({ startTime: "1000", endTime: "1300" });
        expect(command.input[0][4].times[0]).toMatchObject({ startDate: "2027-01-05", startTime: "0900" });
        const id = records.prepare("register", intervals);
        records.registerLaunches.link(launch!.localId, 0, id);
        records.mark(id, "ready_for_review");
        publish({ status: "ready_for_review", localId: id, duplicates: [], overlaps: [], unverified: [] });
      },
    });
  expect(sessions).toBe(1);
  if (source === "stopped") {
    const stopped = new CaseStore(file);
    try {
      expect(stopped.removalResult("change-request")).toMatchObject({
        status: "removed_registration_pending", step: "institution_filter", launchId: expect.any(String),
      });
      expect(stopped.read(localId)?.progress).toBe("已刪除");
    } finally { stopped.close(); }
    return;
  }
  expect(results.map(item => item.status)).toEqual(["ready_for_review", "deleted", "registration_preview"]);
  const reopened = new CaseStore(file);
  try {
    expect(reopened.read(localId)?.progress).toBe("已刪除");
    expect(reopened.reportRegistration(results[2].launchId!, 1, "審核中")).toMatchObject({ status: "recorded", progress: "審核中" });
  } finally { reopened.close(); }
});

for (const source of ["local", "user"] as const) {
  test("exact draft status survives reopen and authorizes original lookup: " + source, async ({}, info) => {
    const file = info.outputPath("cases.sqlite");
    const open = () => new CaseStore(file);
    const store = open();
    const location = { locationId: crypto.randomUUID(), code: "DEMO", name: "測試機構",
      city: "臺北市", district: "中正區", kind: "medical" as const, source: "user" as const };
    const located = intervals.map(interval => ({ ...interval, location }));
    const localId = source === "local" ? store.prepare("register", located) :
      store.adoptCase({ ...selection, progress: "未送審", submittedDate: null }, intervals, intervals.map(() => "測試機構"), source === "stopped" ? "user" : source);
    const search = async () => ({ total: 1, cases: [{ ...selection, progress: "未送審", rocSubmittedDate: null }] });
    try {
      if (source === "local") {
        store.recordPreview(localId, selection.caseNumber);
        store.mark(localId, "pending_verification");
        expect(store.read(localId)?.progress).toBeNull();
      }
      const result = await executeQuery(store, { category: "register", ...selection, intent: "status", forceRefresh: true },
        search, async () => []);
      expect(result).toMatchObject({ status: "ok", cases: [{ localId, progress: "未送審", submittedDate: null,
        detailSource: source, intervals }] });
      expect(result).not.toHaveProperty("missingDetails");
    } finally { store.close(); }
    const lookup = await callRemoval({} as never, true, "bbgu_removal_lookup", { ...selection, localId },
      1, new AbortController().signal, open);
    expect(lookup.structuredContent).toMatchObject({ status: "located", localId, progress: "未送審" });
    const reopened = open();
    try {
      expect(reopened.read(localId)).toMatchObject({ progress: "未送審", lastCheckedAt: expect.any(String),
        prefill: source === "local" ? located : intervals, actual: [] });
      expect(reopened.findOpenRegistrations(intervals)).toContain(localId);
      expect((await locateCancellationTarget(reopened, { ...selection, localId }, search)).status).toBe("located");
    } finally { reopened.close(); }
    const requestId = crypto.randomUUID();
    const replies: string[] = [];
    const page = { setDefaultTimeout() {} };
    await runRemoval("cancel", { ...selection, localId, progress: "未送審" },
      reply => replies.push(reply.status), requestId, {
        createStore: open,
        openSession: async () => ({ context: { pages: () => [page] }, closed: Promise.resolve() }) as never,
        createPortalNavigator: () => async () => {},
        inspectQueryPage: search,
        readSupportIntervals: async () => [],
        handoffRemoval: async (_, plan) => { expect(plan.affected).toEqual(source === "local" ? located : intervals); },
        waitForRemoval: async () => false,
        runRegisterCommand: async () => { throw Error("unexpected registration"); },
      });
    expect(replies).toEqual(["ready_for_review", "pending_verification"]);
    const after = open();
    try {
      expect(after.deletionCandidate(localId, selection.caseNumber)?.handoff).toEqual({ requestId, operation: "cancel" });
      expect(after.read(localId)?.progress).toBe("未送審");
    } finally { after.close(); }
  });
}
