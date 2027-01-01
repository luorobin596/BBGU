import { test, expect } from "@playwright/test";
import { EventEmitter } from "node:events";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { Operations, request, type Reply } from "../src/shared/protocol";
import { ManagedBrowser, verifyPage } from "../src/shared/browser";
import { queryCases, handler } from "../src/shared/operations";
import { removalServices } from "../src/cli/removal";
import { CaseStore } from "../src/records/store";
import { parseLaunchInput } from "../src/workflows/register-launch-input";
import { portalHome } from "../src/browser/portal";
import { newLocation } from "../src/records/locations";

const input = { category: "register" as const, caseNumber: "DEMO" };
const query = () => request("case-query", input);
const times = [{ startDate: "2027-12-01", endDate: "2027-12-01", startTime: "0900", endTime: "1200" }];
const groups = [[{ name: "虛構機構", code: "DEMO", city: "臺北市", district: "中正區", kind: "medical", times }]];

test("a receipt does not release the page, queued work and replay are refused", async () => {
  const release = Promise.withResolvers<void>();
  const replies: string[] = [];
  let actions = 0;
  const manager = new Operations(async (_, publish) => {
    actions++;
    publish({ status: "accepted" });
    await release.promise;
    return { status: "finished" };
  });
  const first = query();
  const run = (message: unknown) => manager.dispatch(message, r => replies.push(r.status));
  const owner = run(first);
  await run(query());
  await run(first);
  await run({ ...first, operation: { command: "cancel", input: { caseNumber: "OTHER" } } });
  await run({ ...query(), expires: Date.now() - 10 });
  await run({ ...query(), version: "old" });
  await run({ ...query(), operation: { command: "navigate", input: "about:blank" } });
  await run({ ...query(), operation: { command: "case-query", input: { ...input, url: "private" } } });
  release.resolve();
  await owner;
  expect(actions).toBe(1);
  expect(replies).toEqual(["accepted", "session_busy", "already_received", "request_mismatch",
    "invalid_request", "invalid_request", "invalid_request", "invalid_request"]);
  await run(query());
  expect(actions).toBe(2);
});

function fixture() {
  class Tab extends EventEmitter {
    closed = false;
    isClosed() { return this.closed; }
    url() { return portalHome; }
    setDefaultTimeout() {}
    getByRole() { return { count: async () => 0 }; }
    close() { this.closed = true; this.emit("close"); }
  }
  const pages = [new Tab()];
  const close = Promise.withResolvers<void>();
  let launches = 0, ended = false, online = true;
  const launch = async () => {
    launches++;
    return {
      control: pages[0], connected: () => online, closed: close.promise,
      context: { pages: () => pages, newPage: async () => { const page = new Tab(); pages.push(page); return page; } },
    } as never;
  };
  const visits: string[] = [];
  let menus = 0;
  const navigate = () => {
    const n = ++menus;
    return async () => { visits.push("navigate" + n); };
  };
  return { pages, visits, close, launches: () => launches, ended: () => ended, offline: () => { online = false; },
    manager: (verify: typeof verifyPage) => new ManagedBrowser(() => { ended = true; }, launch, navigate, verify) };
}

test("an open preview remains busy until its tab closes, old results survive, disconnect ends reuse", async () => {
  const f = fixture();
  const manager = f.manager(async () => { f.visits.push("verify"); });
  const first = await manager.acquire();
  const preview = await first.session.context.newPage();
  manager.hold(preview);
  await expect(manager.acquire()).rejects.toThrow("session_busy");
  expect(f.visits).toEqual([]);
  await preview.close();
  const next = await manager.acquire();
  expect(next.session.context).toBe(first.session.context);
  expect(next.session.control).not.toBe(first.session.control);
  expect(first.session.control.isClosed()).toBe(false);
  await next.navigate(next.session.control, "case-query");
  expect(f.visits).toEqual(["verify"]);
  f.offline();
  await expect(manager.acquire()).rejects.toThrow("session_disconnected");
  f.close.resolve();
  await f.close.promise;
  expect(f.ended()).toBe(true);
  expect(f.launches()).toBe(1);
});

test("a login redirect rebuilds navigation once, an unknown page stops", async () => {
  const f = fixture();
  let probes = 0;
  const manager = f.manager(async () => {
    if (++probes === 1) throw Error("portal_login_required");
    if (probes === 3) throw Error("unexpected_origin");
  });
  await manager.acquire();
  await manager.acquire();
  expect(f.visits).toEqual(["navigate2"]);
  await expect(manager.acquire()).rejects.toThrow("unexpected_origin");
  expect(manager.busy).toBe(true);
  expect(f.visits).toHaveLength(1);
});

test("verification requires fresh protected markup, never clicks send or accepts cached responses", async () => {
  const page = Object.assign(new EventEmitter(), {
    route: async () => {}, unroute: async () => {}, url: () => portalHome, mainFrame: () => 1,
    locator: () => ({ filter: () => ({ waitFor: async () => {}, getByRole: () => ({ waitFor: async () => {} }) }) }),
  });
  await expect(verifyPage(page as never, async () => {})).rejects.toThrow("unverified_portal");
  const navigate = async () => { page.emit("response", {
    request: () => ({ isNavigationRequest: () => true, frame: () => 1, url: () => portalHome, redirectedFrom: () => null }),
    ok: () => true, fromServiceWorker: () => false,
  }); };
  await verifyPage(page as never, navigate);
  expect(page.listenerCount("response")).toBe(0);
});

test("local cache bypasses browser and the register grant commits before the login wait", async ({}, info) => {
  const file = info.outputPath("cases.sqlite");
  const create = () => new CaseStore(file);
  const db = create();
  try {
    db.syncSubmitted({ ...input, progress: "已核准", submittedDate: "2026-12-01",
      actual: [{ institutionCode: "DEMO", startAt: "2027-12-01T09:00", endAt: "2027-12-01T12:00" }] });
    expect(await queryCases(input, undefined, create)).toMatchObject({ source: "local", status: "ok" });
    expect(await queryCases({ ...input, forceRefresh: true }, undefined, create)).toBeUndefined();
    const id = randomUUID();
    const grant = db.registerLaunches.begin(id, parseLaunchInput({ groups }).snapshot, Date.now() + 60000)!;
    const replies: Reply[] = [];
    const manager = new ManagedBrowser(() => {}, async () => {
      expect(replies[0]).toEqual({ status: "accepted", localId: id });
      expect(db.registerLaunches.receipt(id).status).toBe("accepted");
      throw Error("offline");
    });
    const runner = new Operations(handler(manager, create));
    await runner.dispatch(request("register", grant, id), result => replies.push(result));
    expect(replies).toEqual([{ status: "accepted", localId: id }]);
    await runner.dispatch(request("register", grant, id), result => replies.push(result));
    expect(replies[1].status).toBe("already_received");
  } finally { db.close(); }
});

test("both removal commands refuse approved cases without opening a browser", async ({}, info) => {
  const file = join(info.outputDir, "cases.sqlite");
  const create = () => new CaseStore(file);
  const store = create();
  store.syncSubmitted({ ...input, progress: "已核准", submittedDate: "2026-12-01",
    actual: [{ institutionCode: "DEMO", startAt: "2027-12-01T09:00", endAt: "2027-12-01T12:00" }] });
  const f = fixture();
  const run = handler(f.manager(async () => {}), create);
  try {
    for (const command of ["cancel", "change"] as const) {
      const message = request(command, { caseNumber: "DEMO", ...(command === "change" ? {
        changes: [{ original: store.findByNumber("DEMO")!.actual[0], replacement: { ...groups[0][0], city: "臺北市", district: "中正區", kind: "medical" } }],
      } : {}) });
      await run(message, () => {});
      expect(store.removalResult(message.id).status).toBe("approved_locked");
      await run(message, () => { throw Error("duplicate"); });
      expect(store.removalResult(message.id).status).toBe("approved_locked");
    }
    expect(f.launches()).toBe(0);
  } finally { store.close(); }
});

test("a live legacy lock blocks reservation, and the build changes with installed code", async ({}, info) => {
  const { reserveBrowser, SessionInUseError } = await import("../src/browser/session");
  const { applicationBuild } = await import("../src/shared/build");
  const { mkdirSync, writeFileSync } = await import("node:fs");
  const lock = info.outputPath("chrome.sqlite");
  const held = await reserveBrowser(lock);
  try { await expect(reserveBrowser(lock)).rejects.toBeInstanceOf(SessionInUseError); }
  finally { held.close(); }
  (await reserveBrowser(lock)).close();
  const root = info.outputPath("app");
  mkdirSync(join(root, "dist"), { recursive: true, mode: 0o700 });
  for (const file of ["package.json", "package-lock.json", "dist/main.js"])
    writeFileSync(join(root, file), "{}", { mode: 0o600 });
  const build = applicationBuild(root);
  writeFileSync(join(root, "dist/main.js"), "updated");
  expect(applicationBuild(root)).not.toBe(build);
});

test("timed out navigation keeps the tab reserved and does not retry", async () => {
  const f = fixture();
  const timeout = Object.assign(Error("timeout"), { name: "TimeoutError" });
  const manager = f.manager(async () => { throw timeout; });
  await manager.acquire();
  await expect(manager.acquire()).rejects.toThrow("timeout");
  await expect(manager.acquire()).rejects.toThrow("session_busy");
  expect(f.pages.length).toBe(2);
  f.pages[1].close();
  expect(manager.busy).toBe(false);
});

test("status reports managed window state without opening or navigating", async () => {
  const f = fixture();
  const browser = f.manager(async () => { throw Error("unexpected_probe"); });
  const status = () => handler(browser)(request("status", {}), () => {});
  expect(await status()).toEqual({ status: "idle" });
  expect(f.launches()).toBe(0);
  const work = await browser.acquire();
  expect(await status()).toEqual({ status: "window_open" });
  browser.hold(work.session.control);
  expect(await status()).toEqual({ status: "session_busy" });
  f.offline();
  expect(await status()).toEqual({ status: "session_closed" });
  expect(f.visits).toEqual([]);
});

test("change owns the session from draft removal through reapplication even after the first receipt", async ({}, info) => {
  const file = info.outputPath("cases.sqlite");
  const create = () => new CaseStore(file);
  const store = create();
  const original = { institutionCode: "DEMO", startAt: "2027-12-01T08:00", endAt: "2027-12-01T10:00" };
  const location = newLocation({ code: "DEMO", name: "虛構機構", city: "臺北市", district: "中正區", kind: "medical" });
  const localId = store.syncDraft(input, [{ ...original, location: { ...location, source: "user" } }]);
  const f = fixture();
  const browser = f.manager(async () => {});
  let confirmed = false;
  const replies: string[] = [];
  const record = (result: Reply) => replies.push(result.status);
  const manager = new Operations(handler(browser, create, {
    ...removalServices,
    inspectQueryPage: async () => confirmed ? { total: 0, cases: [] } :
      { total: 1, cases: [{ caseNumber: "DEMO", progress: "未送審", rocSubmittedDate: null }] },
    readSupportIntervals: async () => [],
    handoffRemoval: async () => { await manager.dispatch(query(), record); },
    waitForRemoval: async () => { confirmed = true; return true; },
    runRegisterCommand: async (context, _, _cmd, _report, _fail, publish, launch, _open, managed) => {
      if (!launch?.requireAll || !managed) throw Error("incomplete");
      await manager.dispatch(query(), record);
      const preview = await context.newPage();
      managed.onPreview(preview);
      publish({ status: "ready_for_review", localId, duplicates: [], overlaps: [], unverified: [] });
    },
  }));
  try {
    const change = request("change", { localId, changes: [{ original, replacement: { ...groups[0][0], city: "臺北市", district: "中正區", kind: "medical" } }] });
    await manager.dispatch(change, record);
    expect(store.removalResult(change.id).status).toBe("registration_preview");
    await manager.dispatch(query(), record);
    expect(replies).toEqual(["accepted", "session_busy", "session_busy", "session_busy"]);
    f.pages.at(-1)!.close();
    await manager.dispatch(request("status", {}), record);
    expect(replies.at(-1)).toBe("window_open");
    expect(f.launches()).toBe(1);
  } finally { store.close(); }
});

test("a missing protected form prevents verification even after a fresh response", async () => {
  const page = Object.assign(new EventEmitter(), {
    route: async () => {}, unroute: async () => {}, url: () => portalHome, mainFrame: () => 1,
    locator: () => ({ filter: () => ({ waitFor: async () => { throw Error("missing_form"); } }) }),
  });
  await expect(verifyPage(page as never, async () => {
    page.emit("response", {
      request: () => ({ isNavigationRequest: () => true, frame: () => 1, url: () => portalHome, redirectedFrom: () => null }),
      ok: () => true, fromServiceWorker: () => false,
    });
  })).rejects.toThrow("missing_form");
  expect(page.listenerCount("response")).toBe(0);
});
