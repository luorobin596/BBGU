import { hasChromeOwner } from "../shared/chrome-process.js";
import { checkFixture } from "./acceptance-check.js";
import { execFileSync } from "node:child_process";
import { existsSync, renameSync, rmSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { reserveBrowser } from "../browser/session.js";
import { createFixture, currentFixture, demoQuery, sameFixture, verifiedBuild } from "../shared/acceptance.js";
import { offlineActive, offlineDirectory } from "../shared/mode.js";
import { claim } from "../shared/runtime.js";
import { address } from "../shared/transport.js";
import { sessionStatus, submitOffline } from "./shared.js";

function confirm(action: string) {
  if (!process.stdin.isTTY || !process.stdout.isTTY || process.send || process.platform !== "darwin")
    throw Error("personal_terminal_required");
  const script = 'display dialog "BBGU 4.2 離線驗收：' + action +
    '？僅限本人操作。" buttons {"取消","確認"} default button "取消" cancel button "取消" with icon caution';
  execFileSync("/usr/bin/osascript", ["-e", script], { stdio: "ignore", timeout: 60_000 });
}

export async function acceptanceCommand(action: string) {
  if (action === "check") {
    if (!offlineActive()) throw Error("offline_required");
    return checkFixture(offlineDirectory);
  }
  if (action === "status") {
    const config = currentFixture();
    if (!config) return { mode: "off" };
    return { mode: "offline", status: await sessionStatus(config), chromeTracked: hasChromeOwner(config) };
  }
  if (action === "start") {
    const build = verifiedBuild();
    confirm("啟用離線驗收並停用正式業務");
    const lock = await reserveBrowser();
    try { createFixture(offlineDirectory, build); } finally { lock.close(); }
    return { mode: "offline", status: "inactive" };
  }
  const config = currentFixture();
  if (!config) throw Error("offline_required");
  if (action === "query") {
    confirm("查詢虛構案件 DEMO-001");
    return submitOffline(config, demoQuery);
  }
  if (action !== "stop" && action !== "recover") throw Error("usage");
  confirm(action === "stop" ? "清除本次虛構資料並結束離線驗收" : "已關閉驗收視窗，同意結束本次驗收殘留的專用 Chrome 主程序並復原");
  const lock = await reserveBrowser();
  try {
    if (!sameFixture(config)) throw Error("offline_unverified");
    if (action === "recover") {
      claim(config, true);
      return { mode: "offline", status: "inactive", chromeTracked: false };
    }
    if (hasChromeOwner(config)) throw Error("chrome_recovery_required");
    if (existsSync(join(config.directory, "active")) || existsSync(address(config))) throw Error("session_busy");
    const retired = config.directory + "-" + randomUUID();
    renameSync(config.directory, retired);
    rmSync(retired, { recursive: true, force: true });
    return { mode: "off" };
  } finally { lock.close(); }
}
