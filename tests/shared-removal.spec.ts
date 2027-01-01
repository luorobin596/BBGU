import { expect, test } from "@playwright/test";
import { CaseStore, type Interval } from "../src/records/store";
import { runRemoval } from "../src/cli/removal";
import { newLocation } from "../src/records/locations";
import { resolveRegistration, runRegistration } from "../src/workflows/register";
import { parseRegistration, confirmedVisitIntervals } from "../src/workflows/register";
import { runSettingsCommand } from "../src/cli/settings";

function four(): Interval[] {
  const locations = ["青禾東站", "青禾西站", "明川北站", "明川南站"].map((name, i) => newLocation({
    code: i < 2 ? "DEMO-A" : "DEMO-B", name, city: "臺北市", district: "中正區", kind: "other",
    address: ["甲路", "乙路", "丙路", "丁路"][i],
  }));
  return locations.map((location, i) => ({ institutionCode: location.code,
    startAt: `2027-12-0${i % 2 ? 5 : 3}T${["08:00","09:00","10:00","13:00"][i]}`,
    endAt: `2027-12-0${i % 2 ? 5 : 3}T${["09:00","10:00","11:00","14:00"][i]}`,
    location: { ...location, source: "legacy" } }));
}
const page = { setDefaultTimeout() {} };
const context = { pages: () => [page] };

for (const progress of ["未送審", "審核中", "已核准"] as const) {
  test(progress + " handles the entire four-location case with one manual handoff", async ({}, info) => {
    const file = info.outputPath("cases.sqlite");
    const intervals = four();
    const store = new CaseStore(file);
    const id = progress === "未送審" ? store.syncDraft({ category: "register", caseNumber: "DEMO-CASE" }, intervals) :
      store.syncSubmitted({ category: "register", caseNumber: "DEMO-CASE", progress, submittedDate: "2027-12-01", actual: intervals });
    store.close();
    let handed = 0, confirmed = false, registrations = 0;
    const replies: string[] = [];
    await runRemoval("cancel", { localId: id, locationId: intervals[1].location!.locationId,
      ...(progress !== "已核准" ? { progress } : {}) },
      r => replies.push(r.status), "cancel-demo", {
        createStore: () => new CaseStore(file),
        openSession: async () => ({ context, closed: Promise.resolve() }) as never,
        createPortalNavigator: () => async () => {},
        inspectQueryPage: async (_, query) => confirmed ?
          query.progress[0] === "申請撤案" ? { total: 1, cases: [{ caseNumber: "DEMO-CASE", progress: "申請撤案", rocSubmittedDate: "1161201" }] } :
            { total: 0, cases: [] } :
          { total: 1, cases: [{ caseNumber: "DEMO-CASE", progress, rocSubmittedDate: progress === "未送審" ? null : "1161201" }] },
        readSupportIntervals: async () => [],
        handoffRemoval: async (_, plan, names, source) => {
          handed++;
          expect(plan.action).toBe(progress === "未送審" ? "delete" : "withdraw");
          expect(plan.affected).toEqual([...intervals].sort((a,b) => a.startAt.localeCompare(b.startAt)));
          expect(names).toEqual(plan.affected.map(i => i.location!.name));
          expect(source).toBe("本機登錄紀錄");
        },
        waitForRemoval: async () => { confirmed = true; return true; },
        runRegisterCommand: async () => { registrations++; },
      });
    expect(handed).toBe(progress === "已核准" ? 0 : 1);
    expect(registrations).toBe(0);
    expect(replies).toEqual(progress === "已核准" ? ["approved_locked"] :
      ["ready_for_review", progress === "未送審" ? "deleted" : "withdrawn"]);
    const reopened = new CaseStore(file);
    try { expect(reopened.read(id)!.actual.length ? reopened.read(id)!.actual : reopened.read(id)!.prefill)
      .toEqual([...intervals].sort((a,b) => a.startAt.localeCompare(b.startAt))); }
    finally { reopened.close(); }
  });
}

for (const stop of ["missing", "abandoned"] as const) {
  test(stop + " prevents removal or reapplication", async ({}, info) => {
    const file = info.outputPath("cases.sqlite");
    const intervals = four();
    if (stop === "missing") delete intervals[1].location;
    const store = new CaseStore(file);
    const id = store.syncDraft({ category: "register", caseNumber: "DEMO-CASE" }, intervals);
    store.close();
    let handoff = 0, register = 0;
    const replies: string[] = [];
    await runRemoval("change", { localId: id, progress: "未送審", changes: [{
      original: { institutionCode: intervals[0].institutionCode, startAt: intervals[0].startAt, endAt: intervals[0].endAt },
      replacement: { name: "青禾東站", code: "DEMO-A", city: "臺北市", district: "中正區", kind: "other",
        address: "甲路", locationId: intervals[0].location!.locationId,
        times: [{ startDate: "2027-12-03", endDate: "2027-12-03", startTime: "0800", endTime: "0830" }] },
    }] }, r => replies.push(r.status), "change-demo", {
      createStore: () => new CaseStore(file),
      openSession: async () => ({ context, closed: Promise.resolve() }) as never,
      createPortalNavigator: () => async () => {},
      inspectQueryPage: async () => ({ total: 1, cases: [{ caseNumber: "DEMO-CASE", progress: "未送審", rocSubmittedDate: null }] }),
      readSupportIntervals: async () => [],
      handoffRemoval: async () => { handoff++; },
      waitForRemoval: async () => false,
      runRegisterCommand: async () => { register++; },
    });
    expect(handoff).toBe(stop === "missing" ? 0 : 1);
    expect(register).toBe(0);
    expect(replies).toContain(stop === "missing" ? "needs_confirmation" : "pending_verification");
  });
}

test("reapplication retains the exact source of unchanged location snapshots", async ({}, info) => {
  const file = info.outputPath("cases.sqlite");
  const intervals = four();
  const store = new CaseStore(file);
  const id = store.syncDraft({ category: "register", caseNumber: "DEMO-CASE" }, intervals);
  store.close();
  let removed = false;
  let after: Interval[] = [];
  const replies: string[] = [];
  await runRemoval("change", { localId: id, changes: [{
    original: { institutionCode: intervals[0].institutionCode, startAt: intervals[0].startAt, endAt: intervals[0].endAt },
    replacement: { name: "青禾東站", code: "DEMO-A", city: "臺北市", district: "中正區", kind: "other", address: "甲路",
      locationId: intervals[0].location!.locationId,
      times: [{ startDate: "2027-12-03", endDate: "2027-12-03", startTime: "0800", endTime: "0830" }] },
  }] }, r => replies.push(r.status), "change-demo", {
    createStore: () => new CaseStore(file),
    openSession: async () => ({ context, closed: Promise.resolve() }) as never,
    createPortalNavigator: () => async () => {},
    inspectQueryPage: async () => removed ? { total: 0, cases: [] } :
      { total: 1, cases: [{ caseNumber: "DEMO-CASE", progress: "未送審", rocSubmittedDate: null }] },
    readSupportIntervals: async () => [],
    handoffRemoval: async (_, plan) => { expect(plan.affected).toHaveLength(4); },
    waitForRemoval: async () => { removed = true; return true; },
    runRegisterCommand: async (_, records, command, _report, _failed, publish, launch) => {
      if (!("input" in command)) throw Error("missing input");
      const groups = await resolveRegistration(command.input, records, async () => { throw Error("lookup"); }, false, true);
      const [result] = await runRegistration(records, groups, { launchId: launch!.localId, requireAll: true,
        preserved: launch!.preserved, search: async () => ({ complete: true, cases: [] }), prepare: async () => "DEMO-NEW" });
      after = records.read(result.localId!)!.prefill;
      publish(result);
    },
  });
  expect(replies).toEqual(["ready_for_review", "deleted", "registration_preview"]);
  expect(after).toHaveLength(4);
  for (const prior of intervals.slice(1)) expect(after.find(i => i.location?.locationId === prior.location!.locationId)).toEqual(prior);
});

for (const kind of ["medical", "other"] as const) {
  test(kind + " change uses the selected location's named shift and preserves three snapshots", async ({}, info) => {
    const file = info.outputPath("settings-and-cases.sqlite");
    const store = new CaseStore(file);
    const apply = async (command: string, input: unknown) => {
      const pending = await runSettingsCommand(store, command, input, async () => true);
      if (!("requestId" in pending)) throw Error("proposal_missing");
      const result = await runSettingsCommand(store, "apply", { requestId: pending.requestId }, async () => true);
      if (result.status !== "applied" || !("change" in result) || result.change?.kind !== "institution") return;
      return result.change.after.locationId;
    };
    const category = kind === "medical" ? "醫事機構" : "非醫事機構";
    const add = (name: string) => apply("propose-institution", { operation: "add", institutionCode: "DEMO",
      institution: { name, city: "臺北市", district: "中正區", category }, aliases: [name + "別名"] });
    const a = (await add("青禾東站"))!, b = (await add("青禾西站"))!;
    await apply("propose-shift", { locationId: a, name: "A 班", aliases: [], startTime: "08:00", endTime: "12:00" });
    await apply("propose-shift", { locationId: b, name: "A 班", aliases: ["西早"], startTime: "09:00", endTime: "13:00" });
    const resolve = (visits: unknown) => resolveRegistration(parseRegistration(visits), store, async () => { throw Error("lookup"); }, true, true);
    const original = confirmedVisitIntervals((await resolve(["青禾東站別名", "青禾西站別名", "青禾東站別名", "青禾西站別名"].map(
      (name, i) => ({ name, code: "DEMO", times: [{ date: `2027-12-0${i + 1}`, shift: "A 班" }] }))))[0])
      .sort((x, y) => x.startAt.localeCompare(y.startAt));
    const id = store.syncDraft({ category: "register", caseNumber: "DEMO-CASE" }, original);
    const target = (await resolve([{ name: "青禾西站別名", code: "DEMO", times: [{ date: "2027-12-06", shift: "西早" }] }]))[0][0];
    store.close();
    let removed = false;
    let prepared: Interval[] = [];
    const replies: string[] = [];
    await runRemoval("change", { localId: id, changes: [{ original: {
      institutionCode: original[1].institutionCode, startAt: original[1].startAt, endAt: original[1].endAt,
    }, replacement: target }] }, r => replies.push(r.status), "change-demo", {
      createStore: () => new CaseStore(file),
      openSession: async () => ({ context, closed: Promise.resolve() }) as never,
      createPortalNavigator: () => async () => {},
      inspectQueryPage: async () => removed ? { total: 0, cases: [] } :
        { total: 1, cases: [{ caseNumber: "DEMO-CASE", progress: "未送審", rocSubmittedDate: null }] },
      readSupportIntervals: async () => [],
      handoffRemoval: async (_, plan) => { expect(plan.affected).toHaveLength(4); },
      waitForRemoval: async () => { removed = true; return true; },
      runRegisterCommand: async (_, records, command, _report, _failed, publish, launch) => {
        if (!("input" in command)) throw Error("missing input");
        const groups = await resolveRegistration(command.input, records, async () => { throw Error("lookup"); }, false, true);
        prepared = confirmedVisitIntervals(groups[0]);
        const [result] = await runRegistration(records, groups, { launchId: launch!.localId, requireAll: true,
          preserved: launch!.preserved, search: async () => ({ complete: true, cases: [] }), prepare: async () => "DEMO-NEW" });
        publish(result);
      },
    });
    expect(replies).toEqual(["ready_for_review", "deleted", "registration_preview"]);
    expect(prepared.find(i => i.startAt === "2027-12-06T09:00")).toMatchObject({
      endAt: "2027-12-06T13:00", location: { locationId: b },
    });
    for (const prior of [original[0], original[2], original[3]]) expect(prepared).toContainEqual(prior);
    const reopened = new CaseStore(file);
    try {
      expect(reopened.read(id)!.prefill).toEqual(original);
      expect(reopened.findLocationShifts(a, "A 班")[0]).toMatchObject({ startTime: "08:00", endTime: "12:00" });
      expect(reopened.findLocationShifts(b, "A 班")[0]).toMatchObject({ startTime: "09:00", endTime: "13:00" });
    } finally { reopened.close(); }
  });
}
