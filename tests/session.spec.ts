import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect, chromium, type BrowserContext } from "@playwright/test";
import { openSession, SessionInUseError } from "../src/browser/session";

const fixture = "https://bbgu.test/";
const formHtml = '<form><label>案件欄位<input name="case"></label></form>';

async function openFixture(context: BrowserContext) {
  await context.route(fixture, route => route.fulfill({ contentType: "text/html; charset=utf-8", body: formHtml }));
  const page = context.pages()[0];
  await page.goto(fixture);
  return page;
}

test("starts an exclusive Chrome session, keeps the last window open and starts fresh after it closes", async () => {
  const root = await mkdtemp(join(tmpdir(), "bbgu-session-"));
  const lock = join(root, "session.sqlite");
  const launch: typeof chromium.launch = options => {
    expect(options).toEqual({ channel: "chrome", headless: false, chromiumSandbox: true });
    return chromium.launch({ ...options, channel: "chromium", headless: true });
  };
  try {
    const first = await openSession(lock, launch);
    try {
      expect(first.context.pages()[0].url()).toBe("about:blank");
      await expect(openSession(lock, launch)).rejects.toBeInstanceOf(SessionInUseError);
      const page = await openFixture(first.context);
      await first.context.addCookies([{ url: fixture, name: "fixture-login", value: "synthetic" }]);
      await page.evaluate(() => localStorage.setItem("fixture-session", "synthetic"));
      await page.getByLabel("案件欄位").fill("synthetic-case");

      const review = await first.context.newPage();
      await review.goto(fixture);
      await page.close();
      expect(review.isClosed()).toBe(false);
      await expect(openSession(lock, launch)).rejects.toBeInstanceOf(SessionInUseError);
      expect((await first.context.cookies()).length).toBe(1);
      expect(await review.evaluate(() => localStorage.getItem("fixture-session"))).toBe("synthetic");

      await review.close();
      await first.closed;
    } finally {
      await first.close();
    }

    const reopened = await openSession(lock, launch);
    try {
      const page = await openFixture(reopened.context);
      expect(await reopened.context.cookies()).toEqual([]);
      expect(await page.evaluate(() => localStorage.getItem("fixture-session"))).toBeNull();
      await expect(page.getByLabel("案件欄位")).toBeEmpty();
    } finally {
      await reopened.close();
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("contention across processes clears after termination and launch failure", async () => {
  const root = await mkdtemp(join(tmpdir(), "bbgu-session-lock-"));
  const lock = join(root, "session.sqlite");
  const builtSession = new URL("../dist/browser/session.js", import.meta.url).href;
  const holder = spawn(process.execPath, ["--input-type=module", "-e", `
    import { openSession } from ${JSON.stringify(builtSession)};
    await openSession(process.argv[1], () => {
      console.log("locked");
      process.stdin.resume();
      return new Promise(() => {});
    });
  `, lock], { stdio: ["pipe", "pipe", "pipe"] });
  const stopped = once(holder, "close");
  const launchFailure = Error("synthetic launch failure");

  try {
    const ready = await Promise.race([
      once(holder.stdout, "data").then(([line]) => String(line).trim()),
      stopped.then(() => "exited before locking"),
    ]);
    expect(ready).toBe("locked");
    await expect(openSession(lock, async () => { throw launchFailure; })).rejects.toBeInstanceOf(SessionInUseError);
    expect(holder.kill("SIGKILL")).toBe(true);
    await stopped;

    for (let attempt = 0; attempt < 2; attempt++) {
      await expect(openSession(lock, async () => { throw launchFailure; })).rejects.toBe(launchFailure);
    }
  } finally {
    if (holder.exitCode === null && holder.signalCode === null) holder.kill("SIGKILL");
    await stopped;
    await rm(root, { recursive: true, force: true });
  }
});
