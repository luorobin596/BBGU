import { expect, test } from "@playwright/test";
import { CaseStore, type Interval } from "../src/records/store";
import { parseRegistration, resolveRegistration, resolveSubmittedIntervals, runRegistration, confirmedVisitIntervals } from "../src/workflows/register";
import { recordLocalRegistration } from "../src/workflows/reconcile";
import { beginSearch, confirmAdoption } from "../src/mcp/tools/adoption";
import { parseLaunchInput } from "../src/workflows/register-launch-input";
import { executeQuery } from "../src/workflows/query-command";
import { runRemoval } from "../src/cli/removal";
import { caseSummary } from "../src/workflows/case-summary";
import { callRegisterLaunch } from "../src/mcp/tools/register-launch";
import { distinctLocationEvidence } from "../src/records/locations";

test("similar names require distinguishing evidence, including a distinct address or option", () => {
  const first = { code: "DEMO", name: "青禾站", city: "臺北市", district: "中正區", kind: "other" as const };
  expect(distinctLocationEvidence(first, { ...first, name: "青禾站。" })).toBe(false);
  expect(distinctLocationEvidence(first, { ...first, name: "青禾站東區" })).toBe(false);
  expect(distinctLocationEvidence({ ...first, address: "甲路" }, { ...first, name: "青禾站東區", address: "乙路" })).toBe(true);
  expect(distinctLocationEvidence({ ...first, optionKey: "A" }, { ...first, name: "青禾站東區", optionKey: "B" })).toBe(true);
});

test("the same organization name under different codes retains separate locations", async ({}, info) => {
  for (const kind of ["medical", "other"] as const) {
    const store = new CaseStore(info.outputPath("codes-" + kind + ".sqlite"));
    try {
      const visits = ["DEMO-A", "DEMO-B"].map((code, index) => ({ name: "青禾聯合站", code, kind,
        city: "臺北市", district: "中正區", times: [{ startDate: "2027-12-03", endDate: "2027-12-03",
          startTime: index ? "1000" : "0800", endTime: index ? "1100" : "0900" }] }));
      const groups = await resolveRegistration(parseRegistration(visits), store, async () => "", true, true);
      const intervals = confirmedVisitIntervals(groups[0]);
      expect(intervals.map(i => i.institutionCode)).toEqual(["DEMO-A", "DEMO-B"]);
      expect(intervals[0].location!.locationId).not.toBe(intervals[1].location!.locationId);
      const id = store.syncDraft({ category: "register", caseNumber: "DEMO-" + kind }, intervals);
      expect(store.read(id)!.prefill).toEqual(intervals);
    } finally { store.close(); }
  }
});

test("user-confirmed submitted times retain each draft location after changes and reopening", async ({}, info) => {
  const file = info.outputPath("confirmed.sqlite");
  const store = new CaseStore(file, () => new Date("2027-01-01T00:00:00Z"));
  const visits = fourLocations("other");
  let id = "", before: Interval[] = [], actual: Interval[] = [];
  try {
    const groups = await resolveRegistration(parseRegistration(visits), store, async () => "", true, true);
    before = confirmedVisitIntervals(groups[0]);
    const [result] = await runRegistration(store, groups, { search: async () => ({ complete: true, cases: [] }),
      prepare: async () => "DEMO-SUBMITTED" });
    id = result.localId!;
    const submitted = visits.map((v, index) => ({ name: v.name, code: v.code,
      times: [{ ...v.times[0], ...(index === 0 ? { endTime: "0830" } : {}) }] }));
    actual = await resolveSubmittedIntervals(submitted, store, id);
    expect(actual.map(i => i.location?.locationId)).toEqual(before.map(i => i.location?.locationId));
    expect(actual[0].endAt).toBe("2027-12-03T08:30");
    recordLocalRegistration(store, id, { caseNumber: "DEMO-SUBMITTED", progress: "審核中",
      submittedDate: "2027-12-06", actual });
    await expect(resolveSubmittedIntervals([{ name: "未知地點", code: "DEMO-C", times: visits[0].times }], store, id))
      .rejects.toThrow("incomplete_institution");
  } finally { store.close(); }
  const reopened = new CaseStore(file);
  try {
    const record = reopened.read(id)!;
    expect(record.actual).toEqual([...actual].sort((a,b) => a.startAt.localeCompare(b.startAt)));
    expect(record.prefill).toEqual([...before].sort((a,b) => a.startAt.localeCompare(b.startAt)));
    expect(record.detailSource).toBe("user");
    expect(reopened.findSavedLocations()).toEqual([]);
  } finally { reopened.close(); }
});

test("MCP adoption requires full evidence for distinct same-code locations", async ({}, info) => {
  const file = info.outputPath("adopt.sqlite");
  const visits = fourLocations("medical").slice(0, 2);
  const intervals = visits.map(v => ({ institutionCode: v.code,
    startAt: v.times[0].startDate + "T" + v.times[0].startTime.replace(/^(..)/, "$1:"),
    endAt: v.times[0].endDate + "T" + v.times[0].endTime.replace(/^(..)/, "$1:") }));
  const messages: string[] = [];
  const server = { elicitInput: async ({ message }: { message: string }) => {
    messages.push(message); return { action: "accept" };
  } } as never;
  const candidate = beginSearch(server)({ caseNumber: "DEMO-ADOPT", progress: "未送審", submittedDate: null,
    intervals: [], verification: "incomplete" });
  if (!("candidateId" in candidate)) throw Error("missing_candidate");
  const request = { candidateId: candidate.candidateId, caseNumber: "DEMO-ADOPT", adoptIntervals: intervals,
    institutionNames: visits.map(v => v.name) };
  const open = () => new CaseStore(file);
  const signal = new AbortController().signal;
  expect((await confirmAdoption(server, request, 1, signal, open)).structuredContent)
    .toMatchObject({ status: "needs_input", fields: ["institutionLocations"] });
  const result = await confirmAdoption(server, { ...request, institutionLocations: visits.map(({ name, city, district, kind }) =>
    ({ name, city, district, kind })) }, 1, signal, open);
  expect(result.structuredContent).toMatchObject({ status: "adopted", detailSource: "user" });
  for (const v of visits) expect(messages[0]).toContain(v.name);
  const store = open();
  try {
    const saved = store.findByNumber("DEMO-ADOPT")!;
    expect(saved.prefill.map(i => i.location?.name)).toEqual(visits.map(v => v.name));
    expect(new Set(saved.prefill.map(i => i.location?.locationId)).size).toBe(2);
    expect(store.findSavedLocations()).toEqual([]);
  } finally { store.close(); }
});

export function fourLocations(kind: "medical" | "other") {
  const names = ["青禾東站", "青禾西站", "明川北站", "明川南站"];
  return names.map((name, index) => ({
    name, code: index < 2 ? "DEMO-A" : "DEMO-B", city: "臺北市", district: "中正區", kind,
    times: [{ startDate: index % 2 ? "2027-12-05" : "2027-12-03",
      endDate: index % 2 ? "2027-12-05" : "2027-12-03",
      startTime: ["0800", "0900", "1000", "1300"][index],
      endTime: ["0900", "1000", "1100", "1400"][index] }],
  }));
}

// Replays the former code-keyed merge with the same inputs as the new workflow.
function formerMerge(visits: ReturnType<typeof fourLocations>) {
  const byCode = new Map<string, typeof visits[number]>();
  for (const visit of visits) {
    const saved = byCode.get(visit.code);
    if (saved && (saved.name !== visit.name || saved.kind !== visit.kind ||
        saved.city !== visit.city || saved.district !== visit.district)) throw Error("invalid_visits");
    byCode.set(visit.code, visit);
  }
}

for (const kind of ["medical", "other"] as const) {
  test(kind + " four locations survive registration, SQLite, queries and one-shift change", async ({}, info) => {
    const file = info.outputPath("cases.sqlite");
    const visits = fourLocations(kind);
    expect(() => formerMerge(visits)).toThrow("invalid_visits");
    const store = new CaseStore(file);
    let id = "";
    let original: Interval[] = [];
    try {
      const parsed = parseRegistration({ groups: [visits] });
      expect(parseLaunchInput({ groups: [visits] }).groups).toHaveLength(1);
      const resolved = await resolveRegistration(parsed, store, async () => { throw Error("unexpected lookup"); }, true, true);
      expect(resolved).toHaveLength(1);
      expect(resolved[0].map(v => v.name)).toEqual(visits.map(v => v.name));
      original = confirmedVisitIntervals(resolved[0]);
      expect(new Set(original.map(i => i.location?.locationId)).size).toBe(4);
      const [result] = await runRegistration(store, resolved, {
        search: async () => ({ complete: true, cases: [] }),
        prepare: async actual => {
          expect(actual.map(v => v.name)).toEqual(visits.map(v => v.name));
          return "DEMO-CASE";
        },
      });
      expect(result.status).toBe("ready_for_review");
      id = result.localId!;
      expect(store.reportPreview(id, "未送審").status).toBe("recorded");
      expect(store.findSavedLocations()).toEqual([]);
      expect(store.findOpenRegistrations([{ ...original[0], location: original[1].location }])).toEqual([id]);
      const overlap = { ...original[0], startAt: "2027-12-03T08:30", endAt: "2027-12-03T09:30" };
      const [blocked] = await runRegistration(store, [[{ ...resolved[0][0], times: [{
        startDate: "2027-12-03", endDate: "2027-12-03", startTime: "0830", endTime: "0930",
      }] }]], { search: async () => ({ complete: true, cases: [] }),
        prepare: async () => { throw Error("must not prepare"); } });
      expect(blocked.status).toBe("pending_verification");
      expect(store.findOpenRegistrations([overlap])).toEqual([id]);
    } finally { store.close(); }

    const reopened = new CaseStore(file);
    try {
      const saved = reopened.read(id)!;
      expect(saved.prefill).toEqual([...original].sort((a,b) => a.startAt.localeCompare(b.startAt)));
      const summary = caseSummary(reopened, saved);
      expect(summary.institutionNames).toEqual(saved.prefill.map(i => i.location!.name));
      const query = async (filter: object) => executeQuery(reopened, { category: "register", localOnly: true,
        dates: { from: "2027-12-03", to: "2027-12-05" }, ...filter }, async () => { throw Error("no portal"); }, async () => []);
      expect((await query({ institutionCode: "DEMO-A" })).cases).toHaveLength(1);
      const selected = await query({ locationId: original[1].location!.locationId });
      expect(selected.cases).toHaveLength(1);
      expect(selected.cases[0].intervals).toHaveLength(4);
      expect((await query({ institutionName: visits[1].name })).cases).toHaveLength(1);
      expect((await query({ institutionName: visits[1].name, institutionCode: "DEMO-B" })).cases).toHaveLength(0);
    } finally { reopened.close(); }

    let removed = false;
    let reapplication: Interval[] = [];
    const events: string[] = [];
    await runRemoval("change", { localId: id, changes: [{ original: {
      institutionCode: original[0].institutionCode, startAt: original[0].startAt, endAt: original[0].endAt,
    }, replacement: { ...visits[0], times: [{ ...visits[0].times[0], endTime: "0830" }] } }] },
    r => events.push(r.status), "change-demo", {
      createStore: () => new CaseStore(file),
      openSession: async () => ({ context: { pages: () => [{ setDefaultTimeout() {} }] }, closed: Promise.resolve() }) as never,
      createPortalNavigator: () => async () => {},
      inspectQueryPage: async () => removed ? { total: 0, cases: [] } :
        { total: 1, cases: [{ caseNumber: "DEMO-CASE", progress: "未送審", rocSubmittedDate: null }] },
      readSupportIntervals: async () => [],
      handoffRemoval: async (_, plan, names, source) => {
        expect(plan.action).toBe("delete");
        expect(plan.affected).toHaveLength(4);
        expect(new Set(names)).toEqual(new Set(visits.map(v => v.name)));
        expect(source).toBe("本機登錄紀錄");
      },
      waitForRemoval: async () => { removed = true; return true; },
      runRegisterCommand: async (_, records, command, _report, _failed, publish, launch) => {
        if (!("input" in command)) throw Error("missing input");
        const groups = await resolveRegistration(command.input, records, async () => { throw Error("lookup"); }, false, true);
        reapplication = confirmedVisitIntervals(groups[0]);
        const [result] = await runRegistration(records, groups, { launchId: launch!.localId, requireAll: true,
          search: async () => ({ complete: true, cases: [] }), prepare: async () => "DEMO-REAPPLY" });
        publish(result);
      },
    });
    expect(events).toEqual(["ready_for_review", "deleted", "registration_preview"]);
    expect(reapplication).toHaveLength(4);
    for (const before of original) {
      const after = reapplication.find(i => i.location?.locationId === before.location?.locationId)!;
      expect(after.location).toEqual(before.location);
      expect(after.startAt).toBe(before.startAt);
      expect(after.endAt).toBe(before === original[0] ? "2027-12-03T08:30" : before.endAt);
    }
    const final = new CaseStore(file);
    try {
      expect(final.read(id)?.progress).toBe("已刪除");
      expect(final.findSavedLocations()).toEqual([]);
      expect(final.findByNumber("DEMO-REAPPLY")?.prefill).toHaveLength(4);
    } finally { final.close(); }
  });
}

test("incomplete, conflicting and formatting-only location evidence stops before lookup", async ({}, info) => {
  const store = new CaseStore(info.outputPath("cases.sqlite"));
  const base = fourLocations("medical")[0];
  let lookups = 0;
  const lookup = async () => { lookups++; return "DEMO-A"; };
  try {
    store.saveInstitution({ code: "DEMO-A", name: base.name, city: base.city, district: base.district,
      category: "醫事機構", aliases: ["青禾"] });
    await expect(resolveRegistration(parseRegistration([{ ...base, name: "未確認站", code: undefined, city: undefined }]), store, lookup, true, true))
      .rejects.toThrow("incomplete_institution");
    for (const bad of [{ ...base, name: "青禾東站。"}, { ...base, district: "中山區" }, { ...base, name: "青禾" , district: "中山區" }])
      await expect(resolveRegistration(parseRegistration([bad]), store, lookup, true, true)).rejects.toThrow("institution_conflict");
    expect(lookups).toBe(0);
    const resolved = await resolveRegistration(parseRegistration([{ ...base, code: undefined }]), store, lookup, true, true);
    expect(resolved[0][0].code).toBe("DEMO-A");
  } finally { store.close(); }
});

test("MCP launch summarizes one group and preserves the approved four locations before dispatch", async ({}, info) => {
  const file = info.outputPath("mcp.sqlite");
  const messages: string[] = [];
  let dispatched = 0;
  const visits = fourLocations("other");
  const reply = await callRegisterLaunch({
    elicitInput: async (request: { message: string }) => { messages.push(request.message); return { action: "accept" }; },
  } as never, {
    createStore: () => new CaseStore(file),
    dispatch: grant => {
      dispatched++;
      const store = new CaseStore(file);
      try {
        expect(JSON.parse(grant.input).groups[0].map((v: { name: string }) => v.name)).toEqual(visits.map(v => v.name));
        expect(store.registerLaunches.accept(grant)).toBeTruthy();
      } finally { store.close(); }
      return () => false;
    },
  }, "bbgu_register_launch", { groups: [visits] }, 1, new AbortController().signal);
  expect(reply.structuredContent?.status).toBe("accepted");
  expect(dispatched).toBe(1);
  expect(messages).toHaveLength(2);
  for (const v of visits) for (const value of [v.name, v.code, v.city, v.district, v.times[0].startTime])
    expect(messages[0]).toContain(value);
  expect(messages[0]).toContain("第 1 組");
  expect(messages[0]).not.toContain("第 2 組");
});

test("same name and code at different addresses remain distinct through progress and detail reordering", async ({}, info) => {
  const file = info.outputPath("cases.sqlite");
  let store = new CaseStore(file);
  const base = { name: "青禾站", code: "DEMO", city: "臺北市", district: "中正區", kind: "other" as const };
  const times = ["0800", "1000"].map(startTime => ({ startDate: "2027-12-03", endDate: "2027-12-03",
    startTime, endTime: startTime === "0800" ? "0900" : "1100" }));
  const visits = [{ ...base, address: "甲路 10 號", times: [times[0]] },
    { ...base, address: "乙路 20 號", distinctLocation: true, times: [times[1]] }];
  let localId = "";
  let original: Interval[] = [];
  try {
    const groups = await resolveRegistration(parseRegistration(visits), store, async () => "", true, true);
    original = confirmedVisitIntervals(groups[0]);
    expect(original[0].location?.locationId).not.toBe(original[1].location?.locationId);
    const [result] = await runRegistration(store, groups, { search: async () => ({ complete: true, cases: [] }),
      prepare: async () => "DEMO-ADDRESS" });
    localId = result.localId!;
  } finally { store.close(); }
  store = new CaseStore(file);
  try {
    const query = (filter: object) => executeQuery(store, { category: "register", localOnly: true,
      dates: { from: "2027-12-03", to: "2027-12-03" }, ...filter }, async () => { throw Error("portal"); }, async () => []);
    expect((await query({ institutionName: "青禾站" })).status).toBe("needs_confirmation");
    expect((await query({ locationId: original[1].location!.locationId })).cases[0].intervals).toHaveLength(2);
    await executeQuery(store, { category: "register", caseNumber: "DEMO-ADDRESS", intent: "status", forceRefresh: true },
      async q => q.progress[0] === "審核中" ? { total: 1, cases: [{ caseNumber: "DEMO-ADDRESS", progress: "審核中", rocSubmittedDate: "1161201" }] }
        : { total: 0, cases: [] }, async () => { throw Error("list status must not read details"); });
    expect(store.read(localId)!.prefill).toEqual(original);
    store.syncSubmitted({ category: "register", caseNumber: "DEMO-ADDRESS", progress: "審核中", submittedDate: "2027-12-01",
      actual: [...original].reverse().map(({ institutionCode, startAt, endAt }) => ({ institutionCode, startAt, endAt })) });
    expect(store.read(localId)!.actual).toEqual(original);
    expect(store.findSavedLocations()).toEqual([]);
  } finally { store.close(); }
});
