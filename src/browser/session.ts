import { homedir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";

export class ProfileInUseError extends Error {}

export async function openSession(
  profile = join(homedir(), ".bbgu", "chrome-profile"),
  launch = chromium.launchPersistentContext.bind(chromium),
) {
  if (process.env.DEBUG || process.env.PWDEBUG) throw Error("debug_enabled");
  try {
    // Chrome holds its native profile lock until the persistent browser exits.
    return await launch(profile, { channel: "chrome", headless: false, chromiumSandbox: true });
  } catch (error) {
    if (error instanceof Error &&
        /profile is already in use|Opening in existing browser session|正於現有瀏覽器工作階段中開啟|exitCode=21\b/i.test(error.message)) {
      throw new ProfileInUseError();
    }
    throw error;
  }
}
