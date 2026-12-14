import { requireProduction } from "../shared/mode.js";
import { mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { chromium, type Browser } from "playwright";

export class SessionInUseError extends Error {}

export async function reserveBrowser(lockPath = join(homedir(), ".bbgu", "chrome-session.sqlite")) {
  await mkdir(dirname(lockPath), { recursive: true, mode: 0o700 });
  const lock = new DatabaseSync(lockPath, { timeout: 0 });
  try {
    lock.exec("BEGIN IMMEDIATE");
    return lock;
  } catch (error) {
    lock.close();
    if (error instanceof Error && "errcode" in error && error.errcode === 5) throw new SessionInUseError();
    throw error;
  }
}

export async function openSession(
  lockPath = join(homedir(), ".bbgu", "chrome-session.sqlite"),
  launch = chromium.launch.bind(chromium),
  reservation?: DatabaseSync,
  offline = false,
  sessionFlag?: string,
) {
  if (process.env.DEBUG || process.env.PWDEBUG) throw Error("debug_enabled");
  const lock = reservation ?? await reserveBrowser(lockPath);
  const releaseLock = () => { if (!reservation && lock.isOpen) lock.close(); };
  let browser: Browser | undefined;
  try {
    if (!offline) requireProduction();
    const chrome = await launch({ channel: "chrome", headless: false, chromiumSandbox: true,
      ...(sessionFlag ? { args: [sessionFlag] } : {}) });
    browser = chrome;
    const closed = new Promise<void>((resolve) => {
      const release = () => {
        releaseLock();
        resolve();
      };
      chrome.once("disconnected", release);
      if (!chrome.isConnected()) release();
    });

    const context = await chrome.newContext({ acceptDownloads: false, serviceWorkers: "block" });
    let closing: Promise<void> | undefined;
    const close = () => closing ??= chrome.close();
    const closeBrowser = () => {
      if (chrome.isConnected()) void close().catch(() => {});
    };
    context.once("close", closeBrowser);
    context.on("page", (page) => {
      page.once("close", () => {
        if (context.pages().length === 0) closeBrowser();
      });
    });
    const control = await context.newPage();
    return { context, close, closed, control, connected: () => chrome.isConnected() && chrome.contexts().includes(context) };
  } catch (error) {
    await browser?.close().catch(() => {});
    releaseLock();
    throw error;
  }
}
