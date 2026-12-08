import { spawn } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { openSession } from "../../dist/browser/session.js";
import { runRegisterLaunch } from "../../dist/cli/register-launch.js";
import { serveMcp } from "../../dist/mcp/server.js";
import { CaseStore } from "../../dist/records/store.js";
import "./register-cli-preload.mjs";

const root = process.env.BBGU_TEST_DIRECTORY;
const createStore = () => new CaseStore(join(root, "cases.sqlite"));

if (process.argv[2] === "worker") {
  let input = "";
  process.stdin.setEncoding("utf8");
  for await (const chunk of process.stdin) input += chunk;
  const open = async () => {
    const session = await openSession(join(root, "session.sqlite"));
    // The test emulates the operator only after the MCP process has disconnected.
    const timer = setTimeout(() => { void session.close(); }, 20_000);
    void session.closed.then(() => clearTimeout(timer));
    void (async () => {
      const signal = join(root, "review-when-ready");
      let requested = false;
      while (!requested && session.context.pages().length) {
        requested = await readFile(signal, "utf8").then(() => true, () => false);
        if (!requested) await delay(20);
      }
      if (requested) {
        try {
          const page = session.context.pages().find(page => new URL(page.url()).pathname === "/fixture/register");
          const note = page.getByLabel("覆核備註");
          await note.fill("跨程序人工覆核", { timeout: 2000 });
          await writeFile(join(root, "reviewed"), await note.inputValue());
        } finally {
          await session.close();
        }
      }
    })().catch(() => {});
    return session;
  };
  await runRegisterLaunch(JSON.parse(input), createStore, open, 100);
  await writeFile(join(root, "worker-closed"), "closed");
} else {
  await serveMcp(undefined, undefined, { createStore, dispatch(grant) {
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), "worker"], {
      detached: true, stdio: ["pipe", "ignore", "ignore"], env: process.env,
    });
    let failed = false;
    child.on("error", () => { failed = true; });
    child.stdin.on("error", () => { failed = true; });
    child.stdin.end(JSON.stringify(grant));
    child.unref();
    return () => failed || child.exitCode !== null;
  } });
}
