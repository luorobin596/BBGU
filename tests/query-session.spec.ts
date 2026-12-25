import { fork } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { EventEmitter } from "node:events";
import { CaseStore } from "../src/records/store";
import { executeQuery, type QueryRequest } from "../src/workflows/query-command";
import { QuerySession } from "../src/cli/query-session";
import { QueryConnection } from "../src/mcp/query-connection";

const day = "2027-01-04";
const shift = { institutionCode: "DEMO", startAt: day + "T08:00", endAt: day + "T12:00" };
const input: QueryRequest = { category: "register", dates: { from: day, to: day }, institutionName: "測試機構",
  startTime: "08:00", endTime: "12:00" };
const empty = { total: 0, cases: [] };
const listing = (progress: string, caseNumber = "NO1") => ({ total: 1, cases: [
  { caseNumber, progress, rocSubmittedDate: progress === "未送審" ? null : "1151213" },
] });
const now = () => new Date("2026-12-01T00:00:00Z");

function preview(store: CaseStore) {
  const id = store.prepare("register", [shift]);
  const grant = store.registerLaunches.begin(id, JSON.stringify({ groups: [[{ name: input.institutionName, times: [
    { startDate: day, endDate: day, startTime: "0800", endTime: "1200" },
  ] }]] }), Date.now() + 60000)!;
  store.registerLaunches.accept(grant);
  store.registerLaunches.link(id, 0, id);
  store.mark(id, "ready_for_review");
  store.mark(id, "pending_verification");
  return id;
}

test("date matches wait for a choice and status requires a case number", async ({}, info) => {
  const store = new CaseStore(info.outputPath("cases.sqlite"), now);
  try {
    const localId = preview(store);
    const unexpectedSearch = async () => { throw Error("unexpected platform query"); };
    const local = await executeQuery(store, input, unexpectedSearch, async () => []);
    expect(local).toMatchObject({ status: "needs_confirmation", choices: ["status", "discover"],
      cases: [{ localId, caseNumber: null, verification: "incomplete", detailSource: "local",
        institutionNames: ["測試機構"], intervals: [shift] }] });
    const selected = await executeQuery(store, { category: "register", localId, intent: "status" },
      unexpectedSearch, async () => []);
    expect(selected.status).toBe("needs_input");
  } finally { store.close(); }
});

test("portal summary retains local draft fields without promoting them to actual intervals", async ({}, info) => {
  const store = new CaseStore(info.outputPath("draft.sqlite"), now);
  try {
    const localId = preview(store);
    store.bindPreviewDraft(localId, "NO1");
    const result = await executeQuery(store, { category: "register", caseNumber: "NO1", intent: "status" },
      async () => listing("未送審"), async () => { throw Error("unexpected detail read"); });
    expect(result.cases).toEqual([{ localId, progressVerified: true, caseNumber: "NO1", progress: "未送審", submittedDate: null,
      detailSource: "local", verification: "incomplete", institutionNames: ["測試機構"], intervals: [shift] }]);
    expect(store.read(localId)?.actual).toEqual([]);
  } finally { store.close(); }
});

for (const progress of ["未送審", "審核中", "已核准"]) {
  test("old previews without progress use separate searches and bind " + progress, async ({}, info) => {
    const store = new CaseStore(info.outputPath("cases.sqlite"), now);
    try {
      const id = preview(store);
      const calls: string[][] = [];
      const reply = await executeQuery(store, { category: "register", localId: id }, async q => {
        calls.push(q.progress);
        expect(q.institutionCode).toBe("DEMO");
        expect(q).not.toHaveProperty("startTime");
        return q.progress[0] === progress ? listing(progress) : empty;
      }, async () => [shift]);
      expect(calls).toEqual([["未送審"], ["審核中"], ["已核准"]]);
      expect(reply).toMatchObject({ status: "ok", cases: [{ localId: id, progress }] });
      expect(store.findByNumber("NO1")?.localId).toBe(id);
      expect(store.read(id)?.prefill).toEqual([shift]);
      expect(store.read(id)?.submittedDate).toBe(progress === "未送審" ? null : "2026-12-13");
      calls.length = 0;
      await executeQuery(store, { category: "register", localId: id }, async q => {
        expect(q.caseNumber).toBe("NO1");
        calls.push(q.progress);
        return q.progress[0] === "審核中" ? empty : listing(q.progress[0]);
      }, async () => [shift]);
      expect(calls).toEqual(progress === "已核准" ? [] : progress === "審核中" ? [["審核中"], ["已核准"]] : [["未送審"]]);
      expect(store.read(id)?.progress).toBe(progress === "未送審" ? progress : "已核准");
    } finally { store.close(); }
  });
}

test("incomplete, mismatched or ambiguous evidence cannot bind the old preview", async ({}, info) => {
  const store = new CaseStore(info.outputPath("cases.sqlite"), now);
  try {
    const id = preview(store);
    for (const variant of ["partial", "missing", "mismatch", "multiple"]) {
      const result = await executeQuery(store, { category: "register", localId: id }, async q => {
        if (q.progress[0] === "未送審") return listing("未送審");
        if (variant === "partial") return { total: 2, cases: [] };
        if (variant === "multiple") return listing(q.progress[0], "OTHER");
        return empty;
      }, async () => variant === "missing" ? [] : variant === "mismatch" ? [{ ...shift, institutionCode: "OTHER" }] : [shift]);
      expect(result.status).not.toBe("ok");
      expect(store.read(id)?.caseNumber).toBeNull();
      expect(store.findByNumber("NO1")).toBeUndefined();
    }
  } finally { store.close(); }
});

test("specific cache, force refresh, explicit filters and date lists have distinct scopes", async ({}, info) => {
  const store = new CaseStore(info.outputPath("cases.sqlite"), now);
  try {
    const localId = store.syncSubmitted({ category: "register", caseNumber: "NO1", progress: "已核准", submittedDate: "2026-12-13", actual: [shift] });
    const exact = { ...input, institutionName: undefined, institutionCode: "DEMO" };
    const calls: unknown[] = [];
    const search = async (q: unknown) => { calls.push(q); return empty; };
    expect(await executeQuery(store, exact, search, async () => [])).toMatchObject({
      status: "needs_confirmation", choices: ["status", "discover"], cases: [{ localId, caseNumber: "NO1" }],
    });
    expect((await executeQuery(store, { category: "register", localId }, search, async () => [])).status).toBe("ok");
    expect(calls).toHaveLength(0);
    await executeQuery(store, { category: "register", localId, forceRefresh: true }, search, async () => []);
    expect(calls[0]).toMatchObject({ caseNumber: "NO1", progress: ["已核准"] });
    await executeQuery(store, { category: "register", dates: input.dates, progress: ["審核中", "已核准"] }, search, async () => []);
    expect(calls[1]).not.toHaveProperty("caseNumber");
    await executeQuery(store, { ...input, institutionName: "別家機構" }, search, async () => []);
    expect(calls[2]).toMatchObject({ dates: input.dates, institutionName: "別家機構" });
    expect(calls[2]).not.toHaveProperty("caseNumber");
  } finally { store.close(); }
});

test("different queries reuse the navigator and session until the user's window closes", async ({}, info) => {
  let launches = 0, navigators = 0, visits = 0;
  const close = Promise.withResolvers<void>();
  const page = { setDefaultTimeout() {} };
  const session = new QuerySession({
    openSession: async () => { launches++; return { context: { pages: () => [page] }, closed: close.promise } as never; },
    createPortalNavigator: () => { navigators++; return async active => { expect(active).toBe(page); visits++; }; },
    inspectQueryPage: async () => empty,
    readSupportIntervals: async () => [],
    createStore: () => new CaseStore(info.outputPath("cases.sqlite"), now),
  });
  for (const caseNumber of ["NO1", "NO2"])
    await session.query({ category: "register", caseNumber, progress: ["審核中"] });
  expect([launches, navigators, visits]).toEqual([1, 1, 2]);
  close.resolve();
  await close.promise;
  expect(session.reusable).toBe(false);
});

test("connection serializes queries and transfers the same worker once to a confirmed change", async () => {
  let launches = 0;
  const calls: string[] = [];
  class Worker extends EventEmitter {
    connected = true;
    unref() {}
    disconnect() { this.connected = false; this.emit("disconnect"); }
    send(message: { command: string; requestId: string }, done: () => void) {
      calls.push(message.command);
      done();
      queueMicrotask(() => this.emit("message", message.requestId ?? { reusable: true, result: "ok" }));
    }
  }
  const connection = new QueryConnection(() => { launches++; return new Worker() as never; });
  const first = connection.query(input);
  await expect(connection.query(input)).rejects.toThrow("session_busy");
  expect(await first).toBe("ok");
  await connection.query(input);
  expect(await connection.remove("change", "REQUEST", {})).toBe(true);
  expect(await connection.remove("cancel", "OTHER", {})).toBe(false);
  expect(launches).toBe(1);
  expect(calls).toEqual(["case-query", "case-query", "change"]);
});

test("expired login ends reuse without attempting another login", async ({}, info) => {
  let visits = 0;
  const session = new QuerySession({
    openSession: async () => ({ context: { pages: () => [{ setDefaultTimeout() {} }] }, closed: new Promise(() => {}) } as never),
    createPortalNavigator: () => async () => { if (++visits === 2) throw Error("portal_login_required"); },
    inspectQueryPage: async () => empty, readSupportIntervals: async () => [],
    createStore: () => new CaseStore(info.outputPath("cases.sqlite"), now),
  });
  const filter = { ...input, progress: ["審核中"] };
  await session.query(filter);
  expect(await session.query(filter)).toMatchObject({ status: "failed", reason: "登入失效" });
  expect(session.reusable).toBe(false);
  await expect(session.query(filter)).rejects.toThrow("closed_query_session");
  expect(visits).toBe(2);
});

test("register grant uses the authenticated worker, and disconnection never retries a query", async () => {
  const calls: string[] = [];
  class Worker extends EventEmitter {
    connected = true;
    unref() {}
    disconnect() { this.connected = false; this.emit("disconnect"); }
    send(message: { command: string; input: unknown }, done: () => void) {
      calls.push(message.command);
      done();
      if (message.command === "register") return;
      if (calls.length > 2) return this.disconnect();
      this.emit("message", { reusable: true, result: "ok" });
    }
  }
  const connection = new QueryConnection(() => new Worker() as never);
  await connection.query(input);
  expect(connection.reusable).toBe(true);
  expect(connection.register({ localId: "ID", nonce: "fixture", input: "fixture" })).toBeDefined();
  expect(connection.reusable).toBe(false);
  await expect(connection.query(input)).rejects.toThrow("worker_disconnected");
  expect(calls).toEqual(["case-query", "register", "case-query"]);
});

test("compiled CLI worker receives two IPC queries then hands the connection to cancel", async ({}, info) => {
  const fixture = info.outputPath("worker.mjs");
  const module = new URL("../dist/cli/query-worker.js", import.meta.url).href;
  await writeFile(fixture, `
    import { serveQueryWorker } from ${JSON.stringify(module)};
    let requests = 0;
    serveQueryWorker({
      reusable: true,
      closed: new Promise(() => {}),
      async query() { return { requests: ++requests }; },
      async transfer(command, input, requestId) {
        process.send(command === "cancel" && requests === 2 ? requestId : "unexpected");
      }
    });
  `);
  const connection = new QueryConnection(() => fork(fixture, [], {
    execArgv: [], stdio: ["ignore", "ignore", "ignore", "ipc"],
  }));
  try {
    expect(await connection.query(input)).toEqual({ requests: 1 });
    expect(await connection.query(input)).toEqual({ requests: 2 });
    expect(await connection.remove("cancel", "REQUEST", {})).toBe(true);
    expect(connection.reusable).toBe(false);
  } finally { connection.close(); }
});

test("bound preview rejects conflicting or stale evidence and retains the approval lock", async ({}, info) => {
  const store = new CaseStore(info.outputPath("bound.sqlite"), now);
  try {
    const id = store.prepare("register", [shift]);
    store.recordPreview(id, "NO1");
    const query = { category: "register", caseNumber: "NO1", intent: "status" } as const;
    const before = store.read(id)!;
    const conflict = await executeQuery(store, { ...input, intent: "discover" }, async () => listing("未送審"),
      async () => [{ ...shift, endAt: day + "T13:00" }]);
    expect(conflict).toMatchObject({ status: "pending_verification", cases: [{ portalIntervals: expect.any(Array) }] });
    expect(store.read(id)).toEqual(before);
    for (const invalid of [listing("未送審", "OTHER"), { ...listing("未送審"), total: 2 },
      { total: 1, cases: [{ caseNumber: "NO1", progress: "未送審", rocSubmittedDate: "1151213" }] }]) {
      const reply = await executeQuery(store, query, async () => invalid, async () => []);
      expect(reply.status).toBe("pending_verification");
      expect(store.read(id)).toEqual(before);
    }
    const approved = await executeQuery(store, query,
      async q => q.progress[0] === "已核准" ? listing("已核准") : empty, async () => []);
    expect(approved).toMatchObject({ status: "ok", cases: [{ progressVerified: true, progress: "已核准" }] });
    expect(store.refreshRegistrationStatus(before, "未送審", null)).toBe(false);
    await executeQuery(store, query, async () => listing("未送審"), async () => []);
    expect(store.read(id)).toMatchObject({ progress: "已核准", submittedDate: "2026-12-13", actual: [] });
  } finally { store.close(); }
});

test("list status cannot overwrite a concurrent change to the bound preview", async ({}, info) => {
  const store = new CaseStore(info.outputPath("concurrent.sqlite"), now);
  try {
    const id = store.prepare("register", [shift]);
    store.recordPreview(id, "NO1");
    const result = await executeQuery(store, { category: "register", localId: id, intent: "status" },
      async () => {
        expect(store.reportPreview(id, "審核中").status).toBe("recorded");
        return listing("未送審");
      }, async () => { throw Error("unexpected detail read"); });
    expect(result.status).toBe("pending_verification");
    expect(store.read(id)?.progress).toBe("審核中");
  } finally { store.close(); }
});
