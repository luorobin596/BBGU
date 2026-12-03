import { spawnSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { shifts, visit } from "./register-fixture";

const entrypoint = fileURLToPath(new URL("../dist/cli/index.js", import.meta.url));
const env = { ...process.env, FORCE_COLOR: undefined };

test("compiled CLI prints help from outside the repository", () => {
  const result = spawnSync(process.execPath, [entrypoint, "--help"], {
    cwd: tmpdir(),
    env,
    encoding: "utf8",
    timeout: 5_000,
  });

  expect(result.status).toBe(0);
  expect(result.stdout).toContain("BBGU");
  expect(result.stderr).toBe("");
});

test("compiled CLI rejects unavailable workflow commands", () => {
  const result = spawnSync(process.execPath, [entrypoint, "register"], {
    env,
    encoding: "utf8",
    timeout: 5_000,
  });

  expect(result.status).toBe(2);
  expect(result.stdout).toBe("");
  expect(result.stderr).toContain("Usage:");
});

test("case-query distinguishes a missing input from browser startup errors", ({}, info) => {
  const result = spawnSync(process.execPath, [entrypoint, "case-query", "--input", info.outputPath("private-case.json")], { env, encoding: "utf8" });
  expect(result.status).toBe(1);
  expect(result.stderr).toContain("找不到 --input");
  expect(result.stderr).not.toContain("private-case");
});

test("a valid query file passes input validation before the debug guard", async ({}, info) => {
  const example = info.outputPath("query.json");
  await writeFile(example, JSON.stringify({ category: "register", progress: ["已核准"], caseNumber: "DEMO" }));
  const result = spawnSync(process.execPath, [entrypoint, "case-query", "--input", example], { env: { ...env, PWDEBUG: "1" }, encoding: "utf8" });
  expect(result.stderr).toContain("已啟用 DEBUG 或 PWDEBUG");

  await writeFile(example, JSON.stringify({ category: "register", progress: ["已核准"], caseNumber: "DEMO", printCaseNumber: "DEMO" }));
  const oldInput = spawnSync(process.execPath, [entrypoint, "case-query", "--input", example], {
    env: { ...env, PWDEBUG: "1" }, encoding: "utf8",
  });
  expect(oldInput.status).toBe(1);
  expect(oldInput.stderr).toContain("請從輸入檔移除 printCaseNumber");
});

test("compiled registration CLI validates input before it attempts to open Chrome", async ({}, info) => {
  const input = info.outputPath("register.json");
  const visits = [visit("A", [shifts[2]]), visit("B", [shifts[3]])];
  for (const [data, message] of [
    [{ groups: [visits], mode: "間斷" }, "本版只支援「持續」"],
    [{ groups: [visits], attachment: "/missing/fixture.pdf" }, "附件欄位留白"],
    [[{ name: "甲機構", times: [{ ...visits[0].times[0], endTime: "0800" }] }], "結束晚於開始"],
    [{ groups: [visits] }, "已啟用 DEBUG 或 PWDEBUG"],
    [visits, "已啟用 DEBUG 或 PWDEBUG"],
  ] as const) {
    await writeFile(input, JSON.stringify(data));
    const result = spawnSync(process.execPath, [entrypoint, "register", "--input", input], {
      env: { ...env, PWDEBUG: "1" }, encoding: "utf8", timeout: 5_000,
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(message);
    expect(result.stderr).not.toContain("fixture.pdf");
  }
});

test("local query summary preserves row order and masks full case numbers", async () => {
  const { querySummaryLines } = await import("../src/cli/query-summary");
  expect(querySummaryLines([
    { caseNumber: "TEST-1234", progress: "已核准", rocSubmittedDate: "1151104" },
    { caseNumber: "123", progress: "未送審", rocSubmittedDate: null },
  ])).toEqual([
    "第 1 列｜案號 ••••1234｜申請進度 已核准｜送審日期（民國） 1151104",
    "第 2 列｜案號 ••••｜申請進度 未送審｜送審日期（民國） 空白",
  ]);
});
