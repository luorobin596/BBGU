import { expect, test } from "@playwright/test";
import { fork, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, existsSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { request } from "../src/shared/protocol";
import { claim } from "../src/shared/runtime";
import { submit, sessionStatus } from "../src/cli/shared";

test("independent clients share one manager, authenticate and recover only after explicit confirmation", async () => {
  const directory = mkdtempSync(join(process.platform === "darwin" ? "/private/tmp" : tmpdir(), "bbgu-ipc-"));
  const config = { directory, build: "fixture", instance: randomUUID() };
  const children: ChildProcess[] = [];
  function start(message?: unknown, override = {}) {
    const child = fork(new URL("./fixtures/shared-manager.mjs", import.meta.url), [], {
      execArgv: [], stdio: ["ignore", "ignore", "ignore", "ipc"],
    });
    children.push(child);
    const reply = once(child, "message").then(([value]) => value);
    child.send({ ...config, message, ...override });
    return { child, reply };
  }
  const query = () => request("case-query", { category: "register", caseNumber: "DEMO" });
  try {
    expect(await sessionStatus(config)).toBe("inactive");
    const a = start(), b = start();
    const results = await Promise.all([a.reply, b.reply]);
    expect(results.sort((x, y) => x.localeCompare(y))).toEqual(["ready", "unavailable"]);
    const owner = await a.reply === "ready" ? a.child : b.child;
    expect(() => claim(config, true)).toThrow();
    expect(existsSync(join(directory, "ipc.key"))).toBe(false);
    expect(existsSync(join(directory, "manager.pub"))).toBe(true);
    expect(await start(query(), { instance: randomUUID() }).reply).toBe("unavailable");
    expect(await start(query(), { build: "old" }).reply).toBe("unavailable");
    writeFileSync(join(directory, "query.json"), JSON.stringify({
      category: "register", forceRefresh: true, caseNumber: "COMPARE",
    }));
    for (const mode of ["mcp", "cli", "mcp"]) {
      const client = fork(new URL("./fixtures/shared-query-client.mjs", import.meta.url), [], {
        execArgv: [], stdio: ["ignore", "ignore", "ignore", "ipc"],
        env: { HOME: directory, USERPROFILE: directory, XDG_DATA_HOME: directory, LOCALAPPDATA: directory },
      });
      children.push(client);
      const response = once(client, "message");
      const exit = once(client, "exit");
      client.send({ ...config, mode });
      expect(await Promise.race([response, exit])).toEqual([{ status: "ok", source: "portal", cases: [] }]);
      expect((await exit)[0]).toBe(0);
    }
    const adopt = request("case-query", { category: "register", caseNumber: "COMPARE", intent: "adopt",
      adoptIntervals: [{ institutionCode: "DEMO", startAt: "2026-12-28T09:00", endAt: "2026-12-28T10:00" }] });
    expect(await start(adopt).reply).toEqual({ status: "ok", source: "portal", cases: [] });
    const first = query();
    expect(await start(first).reply).toEqual({ status: "ok", actions: 1 });
    expect(await start(first).reply).toEqual({ status: "already_received" });
    expect(await start(query()).reply).toEqual({ status: "ok", actions: 2 });
    const cancel = request("cancel", { caseNumber: "DEMO" });
    expect(await start(cancel).reply).toEqual({ status: "accepted" });
    expect(await start(query()).reply).toEqual({ status: "session_busy" });
    const released = once(owner, "message");
    owner.send("release");
    await released;
    expect(await start(cancel).reply).toEqual({ status: "already_received" });
    expect(await submit(config, query(), undefined, async () => { throw Error("should reuse"); })).toEqual({ status: "ok", actions: 4 });
    expect(await sessionStatus(config)).toBe("idle");
    expect(readdirSync(directory).filter(f => f.endsWith(".pub"))).toEqual(["manager.pub"]);
    const lost = request("case-query", { category: "register", caseNumber: "LOST" });
    const signal = new AbortController();
    const executing = once(owner, "message");
    const pending = submit(config, lost, signal.signal);
    await executing;
    signal.abort();
    expect(await pending).toEqual({ status: "needs_verification" });
    expect(await start(lost).reply).toEqual({ status: "already_received" });
    const exit = once(owner, "exit");
    owner.kill("SIGKILL");
    await exit;
    expect(existsSync(join(directory, "active"))).toBe(true);
    expect(await sessionStatus(config)).toBe("session_recovery_required");
    expect(await start().reply).toBe("unavailable");
    claim(config, true);
    expect(existsSync(join(directory, "manager.pub"))).toBe(false);
    const next = start();
    expect(await next.reply).toBe("ready");
    expect(await start(query()).reply).toEqual({ status: "ok", actions: 1 });
    const closed = once(next.child, "exit");
    next.child.send("stop");
    await closed;
    expect(existsSync(join(directory, "active"))).toBe(false);
    expect(readdirSync(directory).filter(f => f.endsWith(".pub"))).toEqual([]);
  } finally {
    for (const child of children) if (child.connected) child.kill();
    rmSync(directory, { recursive: true, force: true });
  }
});
