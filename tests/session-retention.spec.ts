import { fork } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, basename, relative } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { chromium, expect, test } from "@playwright/test";

const fixture = fileURLToPath(new URL("./fixtures/session-retention.mjs", import.meta.url));

async function scan(root: string, marker: string) {
  let files = 0;
  let profiles = 0;
  let cookieDatabases = 0;
  const hits: string[] = [];
  const encodings = [Buffer.from(marker), Buffer.from(marker, "utf16le"), Buffer.from(marker, "utf16le").swap16()];
  for (const entry of await readdir(root, { recursive: true, withFileTypes: true })) {
    if (entry.isDirectory() && entry.name.startsWith("playwright_chromiumdev_profile-")) profiles++;
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    const data = await readFile(path).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
      return null; // Chromium can remove a transient file during the live scan.
    });
    if (!data) continue;
    files++;
    if (encodings.some(bytes => data.includes(bytes))) hits.push(relative(root, path));
    if (basename(path) === "Cookies" && data.subarray(0, 15).toString() === "SQLite format 3") {
      const database = new DatabaseSync(path, { readOnly: true });
      try {
        const row = database.prepare("SELECT name FROM cookies WHERE name = ?").get(marker + "_COOKIE");
        if (row) hits.push(relative(root, path) + " (cookie row)");
        cookieDatabases++;
      } finally {
        database.close();
      }
    }
  }
  return { files, profiles, cookieDatabases, hits };
}

for (const stop of ["close", "node-sigkill", "node-and-chrome-sigkill"] as const) {
  test(`scans readable browser files and reopens after ${stop}`, async ({}, info) => {
    test.skip(process.platform !== "linux", "The browser PID wrapper and process group checks use Linux.");
    const room = await mkdtemp(join(tmpdir(), "bbgu-retention-"));
    const root = join(room, "browser");
    const lock = join(root, "session.sqlite");
    const wrapper = join(room, "chromium");
    const pids = join(room, "pids");
    const marker = "BBGU_FIXTURE_" + randomUUID();
    const env = { ...process.env, BBGU_TEST_CHROME: chromium.executablePath(), BBGU_TEST_PIDS: pids };
    const directories = Object.fromEntries(
      ["TMPDIR", "XDG_CONFIG_HOME", "XDG_CACHE_HOME", "XDG_DATA_HOME", "XDG_STATE_HOME", "XDG_RUNTIME_DIR"]
        .map(key => [key, join(root, key)]),
    );
    const workers: { child: ReturnType<typeof fork>; exited: ReturnType<typeof once> }[] = [];
    const open = (action: "seed" | "fresh") => {
      const child = fork(fixture, [lock, wrapper, action, marker], {
        env: { ...env, ...directories },
        stdio: ["ignore", "ignore", "inherit", "ipc"],
      });
      const exited = once(child, "exit");
      workers.push({ child, exited });
      return { child, exited };
    };
    const browserPids = async () => (await readFile(pids, "utf8").catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
      return "";
    })).trim().split("\n").filter(Boolean).map(Number);
    const killBrowser = (pid: number) => {
      try {
        process.kill(-pid, "SIGKILL");
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
      }
    };
    try {
      await Promise.all(Object.values(directories).map(path => mkdir(path, { recursive: true, mode: 0o700 })));
      await writeFile(wrapper, '#!/bin/sh\nprintf "%s\\n" "$$" >> "$BBGU_TEST_PIDS"\nexec "$BBGU_TEST_CHROME" "$@"\n', { mode: 0o700 });
      const first = open("seed");
      const seeded = await Promise.race([
        once(first.child, "message").then(([message]) => message),
        first.exited.then(([code, signal]) => ({ code, signal })),
      ]);
      expect(seeded).toEqual({ status: "seeded" });
      const live = await scan(root, marker);
      expect(live.files).toBeGreaterThan(0);
      expect(live.profiles).toBe(1);

      if (stop === "close") {
        first.child.send("close");
        expect(await first.exited).toEqual([0, null]);
      } else {
        if (stop === "node-and-chrome-sigkill") {
          const [browserPid] = await browserPids();
          expect(browserPid).toBeGreaterThan(0);
          expect(first.child.kill("SIGSTOP")).toBe(true);
          killBrowser(browserPid);
        }
        expect(first.child.kill("SIGKILL")).toBe(true);
        expect(await first.exited).toEqual([null, "SIGKILL"]);
      }

      const stopped = await scan(root, marker);
      info.annotations.push({ type: "browser file scan", description: JSON.stringify({ live, stopped }) });
      if (stop === "close") expect(stopped.profiles).toBe(0);
      if (stop === "node-and-chrome-sigkill") expect(stopped.profiles).toBe(1);
      const reopened = open("fresh");
      expect(await reopened.exited, "the lock is released and a new session has fresh storage").toEqual([0, null]);
      expect(live.hits, "readable files while Chrome is running").toEqual([]);
      expect(stopped.hits, "readable files after Chrome is stopped").toEqual([]);
    } finally {
      for (const { child, exited } of workers) {
        if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
        await exited;
      }
      for (const pid of await browserPids()) killBrowser(pid);
      await rm(room, { recursive: true, force: true });
    }
  });
}
