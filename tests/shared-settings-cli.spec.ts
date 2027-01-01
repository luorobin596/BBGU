import { expect, test } from "@playwright/test";
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../dist/cli/index.js", import.meta.url));

test("compiled settings CLI proposes, requires a terminal, approves and reads back a location", async ({}, info) => {
  const home = info.outputPath("home");
  mkdirSync(home, { recursive: true });
  const env = { HOME: home, USERPROFILE: home, XDG_DATA_HOME: home, LOCALAPPDATA: home };
  const input = join(home, "input.json");
  const run = (args: string[]) => spawnSync(process.execPath, [cli, "settings", ...args], { env, encoding: "utf8", timeout: 8000 });
  const withInput = (command: string, value: unknown) => {
    writeFileSync(input, JSON.stringify(value));
    const result = run([command, "--input", input]);
    expect(result.status, result.stderr).toBe(0);
    return JSON.parse(result.stdout);
  };
  const apply = (requestId: string, label: string) => {
    const rejected = run(["apply", "--id", requestId]);
    expect(rejected.status).toBe(1);
    expect(rejected.stderr).toContain("終端逐筆核准");
    if (process.platform !== "darwin") return;
    // Supply a disposable terminal and respond only after the approval prompt.
    const terminal = `
import os, pty, select, sys, time
pid, fd = pty.fork()
if pid == 0:
    os.execv(sys.argv[1], sys.argv[1:4] + ['apply', '--id', sys.argv[4]])
output = b''
sent = False
deadline = time.monotonic() + 7
while time.monotonic() < deadline:
    if not select.select([fd], [], [], 0.2)[0]: continue
    try: chunk = os.read(fd, 4096)
    except OSError: break
    if not chunk: break
    output += chunk
    if not sent and '請輸入完整請求識別碼核准'.encode() in output:
        os.write(fd, (sys.argv[4] + '\\n').encode())
        sent = True
else:
    os.kill(pid, 9)
_, status = os.waitpid(pid, 0)
sys.stdout.buffer.write(output)
sys.exit(os.waitstatus_to_exitcode(status) if sent else 1)
`;
    const result = spawnSync("/usr/bin/python3", ["-c", terminal, process.execPath, cli, "settings", requestId],
      { env, encoding: "utf8", timeout: 10000 });
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(result.stdout).toContain(label);
    expect(result.stdout).toContain('"status":"applied"');
  };
  const institution = { name: "青禾東站", city: "臺北市", district: "中正區", category: "非醫事機構" };
  const first = withInput("propose-institution", { operation: "add", institutionCode: "DEMO", institution, aliases: ["東站"] });
  expect(first).toMatchObject({ status: "pending_approval", summary: expect.stringContaining("新增地點") });
  expect(withInput("find-institution", { name: "東站" }).status).toBe("not_found");
  apply(first.requestId, "新增地點");
  if (process.platform !== "darwin") return;
  const id = first.change.after.locationId;
  const updated = withInput("propose-institution", { operation: "update", locationId: id, aliases: ["新東站"] });
  expect(updated.summary).toContain("修改地點");
  apply(updated.requestId, "修改地點");
  expect(withInput("find-institution", { locationId: id }).institution).toMatchObject({ locationId: id, aliases: ["新東站"] });
  const result = run(["result", "--id", updated.requestId]);
  expect(JSON.parse(result.stdout)).toMatchObject({ status: "applied", change: { after: { locationId: id } } });
  const shift = withInput("propose-shift", { locationId: id, name: "A 班", aliases: ["早"], startTime: "08:00", endTime: "12:00" });
  expect(shift.summary).toContain("08:00–12:00");
  apply(shift.requestId, "設定班別");
  expect(withInput("find-shift", { locationId: id, name: "早" }).shift).toMatchObject({ startTime: "08:00", endTime: "12:00" });
});
