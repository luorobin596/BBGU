import { test, expect, chromium } from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openSession, ProfileInUseError } from "../src/browser/session";

test("session requests visible Chrome and an exclusive persistent profile", async () => {
  const profile = await mkdtemp(join(tmpdir(), "bbgu-session-"));
  const launch: typeof chromium.launchPersistentContext = (path, options) => {
    expect(path).toBe(profile);
    expect(options).toEqual({ channel: "chrome", headless: false, chromiumSandbox: true });
    return chromium.launchPersistentContext(path, { ...options, channel: "chromium", headless: true });
  };
  try {
    const first = await openSession(profile, launch);
    try {
      const page = first.pages()[0];
      expect(page.url()).toBe("about:blank");
      await expect(openSession(profile, launch)).rejects.toBeInstanceOf(ProfileInUseError);
      await page.setContent("<title>first session</title>");
      expect(await page.title()).toBe("first session");
    } finally {
      await first.close();
    }
    const reopened = await openSession(profile, launch);
    try {
      expect(reopened.pages()[0].url()).toBe("about:blank");
    } finally {
      await reopened.close();
    }
  } finally {
    await rm(profile, { recursive: true, force: true });
  }
});

test("recognizes the installed Chrome's Traditional Chinese session message", async () => {
  const launch = async () => {
    throw new Error("Target page, context or browser has been closed\n正於現有瀏覽器工作階段中開啟。");
  };
  await expect(openSession("fixture-profile", launch)).rejects.toBeInstanceOf(ProfileInUseError);
});
