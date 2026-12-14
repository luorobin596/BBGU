import { trackChrome } from "./chrome-process.js";
import { currentFixture, sameFixture } from "./acceptance.js";
import { isolate, offlineHandler, offlinePage } from "./offline.js";
import { requireProduction } from "./mode.js";
import { openSession, reserveBrowser, SessionInUseError } from "../browser/session.js";
import { ManagedBrowser } from "./browser.js";
import { handler } from "./operations.js";
import { claim, installedEndpoint } from "./runtime.js";
import { listen, type Endpoint } from "./transport.js";
import type { Handler } from "./protocol.js";

export async function startManager(config: Endpoint, create?: (finish: () => void) => Handler, offline = false) {
  const releaseOwner = claim(config)!;
  let reservation: Awaited<ReturnType<typeof reserveBrowser>> | undefined;
  const release = () => {
    if (reservation?.isOpen) reservation.close();
    releaseOwner();
  };
  let server: Awaited<ReturnType<typeof listen>>;
  let ending = false;
  let running = false;
  let idle: NodeJS.Timeout;
  const finish = () => {
    if (ending) return;
    ending = true;
    clearTimeout(idle);
    server.close(() => release());
  };
  try {
    let browser: ManagedBrowser | undefined;
    if (!create) reservation = await reserveBrowser();
    const launch = () => trackChrome(config,
      flag => openSession(undefined, undefined, reservation, offline, flag), session => session.close());
    let run: Handler;
    if (create) run = create(finish);
    else if (offline) {
      if (!sameFixture(config)) throw Error("offline_unverified");
      browser = new ManagedBrowser(finish, async () => {
        const session = await launch();
        try { await isolate(session.context); return session; }
        catch (error) { await session.close(); throw error; }
      }, () => async () => { throw Error("offline_only"); }, offlinePage);
      run = offlineHandler(browser, config.directory);
    } else {
      requireProduction();
      run = handler(browser = new ManagedBrowser(finish, launch));
    }
    const expire = () => {
      if (!ending && !running && !browser?.active) finish();
    };
    server = await listen(config, async (message, publish) => {
      if (ending) return { status: "session_closed" };
      clearTimeout(idle);
      running = true;
      try { return await run(message, publish); }
      finally {
        running = false;
        if (!ending && !browser?.active) idle = setTimeout(expire, 30_000);
      }
    });
    idle = setTimeout(expire, 30_000);
    return finish;
  } catch (error) { release(); throw error; }
}

if (import.meta.main) {
  try {
    const offline = process.argv[2] === "--offline";
    const config = offline ? currentFixture() : installedEndpoint();
    if (!config || !process.send) throw Error("host_unverified");
    await startManager(config, undefined, offline);
    process.send("ready", () => process.disconnect());
  } catch (error) {
    const busy = error instanceof Error && "errcode" in error && error.errcode === 5;
    process.send?.(busy ? "competing" : error instanceof SessionInUseError ? "session_busy" : "unavailable", () => process.disconnect());
    process.exitCode = 1;
  }
}
