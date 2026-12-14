import { execFileSync, type ChildProcess } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { subscribe, unsubscribe } from "node:diagnostics_channel";
import { lstatSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { z } from "zod";
import type { Endpoint } from "./transport.js";

const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const receipt = z.strictObject({
  instance: z.uuid(), pid: z.number().int().min(2).max(2147483647),
  tag: z.uuid(), profileHash: z.string().regex(/^[a-f0-9]{64}$/),
});
type Receipt = z.infer<typeof receipt>;
const pathFor = (config: Endpoint) => join(config.directory, "chrome-owner.json");
const digest = (profile: string) => createHash("sha256").update(profile).digest("hex");
const flag = (tag: string) => "--bbgu-session=" + tag;

export function hasChromeOwner(config: Endpoint) {
  return !!lstatSync(pathFor(config), { throwIfNoEntry: false });
}

// Observe only the tagged child spawned by this launch. Keep neither the command line
// nor the profile path. The child's exit, not Playwright disconnect, releases ownership.
export async function trackChrome<T>(config: Endpoint, launch: (arg: string) => Promise<T>,
  close: (session: T) => Promise<void>) {
  const tag = randomUUID(), file = pathFor(config);
  let tracked = false;
  const observe = (event: unknown) => {
    const child = (event as { process: ChildProcess }).process;
    child.once("spawn", () => {
      if (!child.pid || child.spawnfile !== chrome || !child.spawnargs.includes(flag(tag))) return;
      const profiles = child.spawnargs.filter(arg => arg.startsWith("--user-data-dir="));
      if (profiles.length !== 1 || !child.spawnargs.includes("--remote-debugging-pipe")) return;
      const profile = profiles[0].slice("--user-data-dir=".length);
      if (dirname(profile) !== tmpdir() || !/^playwright_chromiumdev_profile-[a-zA-Z0-9]+$/.test(basename(profile))) return;
      try {
        const data = receipt.parse({ pid: child.pid, tag, profileHash: digest(profile), instance: config.instance });
        const encoded = JSON.stringify(data);
        writeFileSync(file, encoded, { mode: 0o600, flag: "wx" });
        tracked = true;
        child.once("exit", () => {
          try { if (readFileSync(file, "utf8") === encoded) unlinkSync(file); }
          catch { /* Recovery validates any remaining receipt under the lock. */ }
        });
      } catch { /* Never throw from a child process event. Reject the launch below. */ }
    });
  };
  subscribe("child_process", observe);
  try {
    const session = await launch(flag(tag));
    if (tracked) return session;
    await close(session);
    throw Error("chrome_unverified");
  } finally { unsubscribe("child_process", observe); }
}

function owner(config: Endpoint) {
  const file = pathFor(config);
  const stat = lstatSync(file, { throwIfNoEntry: false });
  if (!stat) return;
  if (!stat.isFile() || stat.uid !== process.getuid?.() || stat.nlink !== 1 || stat.size > 1024 ||
      stat.mode & 0o077) throw Error("chrome_unverified");
  const data = receipt.parse(JSON.parse(readFileSync(file, "utf8")));
  if (data.instance !== config.instance) throw Error("chrome_unverified");
  return data;
}

function readProcess(pid: number) {
  try {
    process.kill(pid, 0);
    return execFileSync("/bin/ps", ["-ww", "-p", String(pid), "-o", "uid=,ppid=,command="],
      { encoding: "utf8", timeout: 2000, stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ESRCH") return undefined;
    throw Error("chrome_unverified");
  }
}

function verified(data: Receipt, line: string) {
  const match = /^(\d+)\s+(\d+)\s+(.+)$/.exec(line);
  if (!match || Number(match[1]) !== process.getuid?.() || Number(match[2]) !== 1 ||
      !match[3].startsWith(chrome + " ")) return false;
  const args = match[3].slice(chrome.length + 1).split(/\s+/);
  const profiles = args.filter(arg => arg.startsWith("--user-data-dir="));
  return args.includes(flag(data.tag)) && args.includes("--remote-debugging-pipe") &&
    !args.some(arg => arg.startsWith("--type=")) && profiles.length === 1 &&
    digest(profiles[0].slice("--user-data-dir=".length)) === data.profileHash;
}

const system = {
  read: readProcess,
  terminate: (pid: number) => { process.kill(pid, "SIGTERM"); },
  wait: () => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100); },
};

// Called only on explicit recovery, while holding both the Chrome and manager locks.
export function recoverChrome(config: Endpoint, api = system) {
  const data = owner(config);
  if (!data) return;
  for (let attempt = 0; attempt <= 50; attempt++) {
    const line = api.read(data.pid);
    if (line === undefined) {
      unlinkSync(pathFor(config));
      return;
    }
    if (!verified(data, line)) throw Error("chrome_unverified");
    if (!attempt) {
      const current = api.read(data.pid);
      if (current === undefined) continue;
      if (current !== line) throw Error("chrome_unverified");
      api.terminate(data.pid);
    }
    api.wait();
  }
  throw Error("chrome_exit_timeout");
}
