import { fork } from "node:child_process";
import { once } from "node:events";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

const entry = fileURLToPath(new URL("../dist/cli/index.js", import.meta.url));
const preload = fileURLToPath(new URL("./fixtures/register-cli-preload.mjs", import.meta.url));

test("compiled Register CLI hands off grouped previews and checks unresolved results before retrying", async ({}, info) => {
  test.setTimeout(60_000);
  const folder = info.outputPath("cli-fixture");
  await mkdir(folder, { recursive: true });
  const visit = (code: string, day: string) => ({
    name: code === "A" ? "甲機構" : "乙機構", code, city: "臺北市", district: "中正區", kind: "medical",
    times: [{ startDate: "2027-12-" + day, endDate: "2027-12-" + day, startTime: "1730", endTime: "2130" }],
  });
  const input = join(folder, "register.json");
  await writeFile(input, JSON.stringify({ groups: [[visit("A", "03"), visit("B", "03")], [visit("A", "05")]] }));

  const workers: { child: ReturnType<typeof fork>; exited: ReturnType<typeof once> }[] = [];
  const launch = () => {
    const child = fork(entry, ["register", "--input", input], {
      execArgv: ["--import", preload],
      env: { ...process.env, BBGU_TEST_DIRECTORY: folder, XDG_DATA_HOME: folder, LOCALAPPDATA: folder },
      silent: true,
    });
    const exited = once(child, "exit");
    workers.push({ child, exited });
    let stdout = "";
    let stderr = "";
    child.stdout!.setEncoding("utf8").on("data", data => { stdout += data; });
    child.stderr!.setEncoding("utf8").on("data", data => { stderr += data; });
    return {
      child, exited,
      output: () => stdout,
      errors: () => stderr,
      send: async (message: string) => {
        const response = once(child, "message");
        child.send(message);
        return (await response)[0] as { prepared?: string; editable?: string; actions: string[]; fixtureError?: string };
      },
    };
  };

  try {
    const first = launch();
    await expect.poll(() => first.output(), { timeout: 20_000 }).toMatch(/ready_for_review｜[\w-]+/);
    const a = await first.send("review");
    expect(a.fixtureError).toBeUndefined();
    expect(a.prepared).toMatch(/^甲機構 .* \| 乙機構 /);
    expect(a.editable).toBe("虛構人工修改");
    expect(a.actions).toContain("searched");
    expect(a.actions).not.toContain("submit");
    await expect.poll(() => first.output().match(/ready_for_review/g)?.length, { timeout: 20_000 }).toBe(2);
    const b = await first.send("review");
    expect(b.fixtureError).toBeUndefined();
    expect(b.prepared).toMatch(/^甲機構 116\/12\/5/);
    expect(b.prepared).not.toContain("乙機構");
    await expect.poll(() => first.output().match(/pending_verification/g)?.length, { timeout: 15_000 }).toBe(2);
    expect((await first.send("close")).actions.filter(action => action === "prepare")).toHaveLength(2);
    expect(await first.exited, first.errors()).toEqual([0, null]);

    const retry = launch();
    await expect.poll(() => retry.output().match(/pending_verification/g)?.length, { timeout: 20_000 }).toBe(2);
    const stopped = await retry.send("close");
    expect(stopped.actions).not.toContain("prepare");
    expect(stopped.actions).not.toContain("submit");
    expect(stopped.actions).toContain("searched");
    expect(await retry.exited, retry.errors()).toEqual([0, null]);
  } finally {
    for (const { child, exited } of workers) {
      if (child.exitCode === null && child.signalCode === null) child.kill("SIGTERM");
      await exited;
    }
  }
});
