import { hasChromeOwner } from "../shared/chrome-process.js";
import { demoInput, demoQuery, sameFixture } from "../shared/acceptance.js";
import { requireProduction } from "../shared/mode.js";
import { existsSync, lstatSync } from "node:fs";
import { join } from "node:path";
import { fork } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { exchange, type Endpoint } from "../shared/transport.js";
import { request, type Request, type Reply } from "../shared/protocol.js";
import { installedEndpoint } from "../shared/runtime.js";
import { queryCases } from "../shared/operations.js";

async function launchManager(offline?: Endpoint) {
  const child = fork(new URL("../shared/manager.js", import.meta.url), offline ? ["--offline"] : [], {
    detached: true, stdio: ["ignore", "ignore", "ignore", "ipc"], execArgv: [],
    env: { PATH: "/usr/bin:/bin:/usr/sbin:/sbin", ...(offline && { TMPDIR: join(offline.directory, "tmp") }) },
  });
  return new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => stop(), 5000);
    const stop = () => { clearTimeout(timeout); reject(Error("manager_unavailable")); };
    child.once("error", stop);
    child.once("disconnect", stop);
    child.once("message", status => {
      clearTimeout(timeout);
      if (status === "ready" || status === "competing") resolve();
      else if (status === "session_busy") reject(Error("session_busy"));
      else stop();
    });
    child.unref();
  });
}

export async function submit(config: Endpoint, message: Request, signal?: AbortSignal, launch = launchManager): Promise<Reply> {
  // Retry only a missing socket before connecting. A lost reply is never a reason to resend.
  for (let i = 0; i < 20; i++) {
    if (signal?.aborted) return { status: "not_applied" };
    try { return await exchange(config, message, signal); }
    catch (error) {
      if (signal?.aborted) return { status: "needs_verification" };
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") return { status: "needs_verification" };
      if (i === 0) {
        try { await launch(); } catch (failure) {
          return { status: failure instanceof Error && failure.message === "session_busy"
            ? "session_busy" : "session_recovery_required" };
        }
      }
      await delay(50);
    }
  }
  return { status: "session_recovery_required" };
}

export async function sessionStatus(config: Endpoint) {
  try {
    const result = await exchange(config, request("status", {}));
    return result.status;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "EACCES" || code === "EPERM") return "session_access_denied";
    return code === "ENOENT" && !hasChromeOwner(config) && !existsSync(join(config.directory, "active"))
      && !lstatSync(join(config.directory, "manager.pub"), { throwIfNoEntry: false })
      ? "inactive" : "session_recovery_required";
  }
}

export async function sharedOperation(command: Request["operation"]["command"], input: unknown, id?: string,
  signal?: AbortSignal): Promise<Reply | undefined> {
  requireProduction();
  const config = installedEndpoint();
  if (!config) return;
  const message = request(command, input, id);
  if (message.operation.command === "case-query") {
    const local = await queryCases(message.operation.input);
    if (local) return local;
  }
  return submit(config, message, signal);
}

export async function submitOffline(config: Endpoint, input: unknown, signal?: AbortSignal) {
  if (!demoInput.safeParse(input).success || !sameFixture(config)) return { status: "offline_only" };
  return submit(config, request("case-query", demoQuery), signal, () => launchManager(config));
}
