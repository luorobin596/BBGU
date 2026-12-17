import { execFileSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { installation, readState, requireIdle, verify, writeState } from "./session-policy.mjs";

function confirmEnable() {
  const prompt = "啟用 BBGU 4.3 正式站共用工作階段？請確認仍使用已驗收的 macOS Codex 本機模式、Ask for approval，且一般工具的權限沒有改變。這不會開啟瀏覽器或送件。";
  try {
    execFileSync("/usr/bin/osascript", ["-e",
      'display dialog "' + prompt + '" buttons {"取消","確認啟用"} default button "取消" cancel button "取消" with icon caution'],
      { stdio: "ignore", timeout: 120000 });
  } catch { throw Error("未取得本人確認，未啟用共用。"); }
}

export function manage(action, locate = installation, confirm = confirmEnable, check = verify) {
  if (!["status", "enable", "disable"].includes(action)) throw Error("操作不明");
  const loc = locate();
  if (action === "status") {
    const state = readState(loc.root);
    try { return { ...check(loc), verified: true }; }
    catch (error) { return { enabled: state.enabled !== false, verified: false, reason: error.message, ...error.details }; }
  }
  requireIdle(loc.parent);
  const lock = new DatabaseSync(join(loc.parent, "chrome-session.sqlite"), { timeout: 0 });
  try {
    lock.exec("BEGIN IMMEDIATE");
    requireIdle(loc.parent);
    if (action === "disable") {
      writeState(loc.root, false);
      return { enabled: false };
    }
    const before = check(loc);
    if (before.enabled) return before;
    confirm();
    const current = locate();
    if (loc.root !== current.root || current.source !== loc.source) throw Error("安裝已改變");
    requireIdle(current.parent);
    const after = check(current);
    if (after.enabled || after.build !== before.build || after.payload !== before.payload) throw Error("共用設定已改變");
    writeState(current.root, true, after.build);
    return { enabled: true, build: after.build };
  } finally { lock.close(); }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    if (process.argv.length !== 3) throw Error("請勿傳入額外參數");
    const result = manage(process.argv[2]);
    console.log(JSON.stringify(result));
    if (result.verified === false) {
      console.error("請依差異核對 4.2 證據。");
      process.exitCode = 1;
    }
  } catch (error) {
    console.error(error.errcode === 5 ? "請先結束 BBGU 工作階段。" : error.message);
    process.exitCode = 1;
  }
}
