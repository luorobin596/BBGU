import { mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { chromium, type Browser } from "playwright";

export class SessionInUseError extends Error {}

export async function openSession(
  lockPath = join(homedir(), ".bbgu", "chrome-session.sqlite"),
  launch = chromium.launch.bind(chromium),
) {
  if (process.env.DEBUG || process.env.PWDEBUG) throw Error("debug_enabled");
  await mkdir(dirname(lockPath), { recursive: true, mode: 0o700 });
  const lock = new DatabaseSync(lockPath, { timeout: 0 });
  let browser: Browser | undefined;
  try {
    try {
      // This database holds only the process lock. The OS releases it on process exit.
      lock.exec("BEGIN IMMEDIATE");
    } catch (error) {
      if (error instanceof Error && "errcode" in error && error.errcode === 5) {
        throw new SessionInUseError();
      }
      throw error;
    }

    const chrome = await launch({ channel: "chrome", headless: false, chromiumSandbox: true });
    browser = chrome;
    const closed = new Promise<void>((resolve) => {
      const release = () => {
        if (lock.isOpen) lock.close();
        resolve();
      };
      chrome.once("disconnected", release);
      if (!chrome.isConnected()) release();
    });

    const context = await chrome.newContext({ acceptDownloads: false });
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
    await context.newPage();
    return { context, close, closed };
  } catch (error) {
    await browser?.close().catch(() => {});
    if (lock.isOpen) lock.close();
    throw error;
  }
}
