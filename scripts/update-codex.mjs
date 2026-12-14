import { homedir } from "node:os";
import { privatePath } from "../dist/shared/runtime.js";
import { reserveBrowser, SessionInUseError } from "../dist/browser/session.js";
import { offlineActive } from "../dist/shared/mode.js";
import { execFileSync } from "node:child_process";
import { mkdir, realpath, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { stageVerifiedMacosRegisterMarketplace } from "./package-openai.mjs";

const codex = "/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex";
const marketplace = "bbgu-register-production";
const pluginId = `bbgu@${marketplace}`;

async function update() {
  const { installed } = JSON.parse(execFileSync(codex, [
    "plugin", "list", "--marketplace", marketplace, "--json",
  ], { encoding: "utf8" }));
  const entry = installed.find(plugin => plugin.pluginId === pluginId);
  if (!entry?.enabled || entry.marketplaceSource?.sourceType !== "local" || entry.source?.source !== "local") {
    throw Error("請先透過本機市集安裝並啟用 BBGU。");
  }

  const source = await realpath(entry.marketplaceSource.source);
  const current = join(source, "plugins", "bbgu");
  if (await realpath(entry.source.path) !== current || await realpath(current) !== current) {
    throw Error("BBGU 市集的套件來源必須是 plugins/bbgu 目錄。");
  }

  const staging = join(source, ".bbgu-update");
  const previous = join(staging, "previous");
  await mkdir(staging, { mode: 0o700 });
  let preserveStaging = false;
  try {
    const next = await stageVerifiedMacosRegisterMarketplace(join(staging, "next"));
    execFileSync("npm", ["ci", "--prefix", next, "--omit=dev", "--ignore-scripts",
      "--prefer-offline", "--no-audit", "--no-fund", "--no-bin-links", "--logs-max=0"], { stdio: "inherit" });

    await rename(current, previous);
    let replaced = false;
    try {
      await rename(next, current);
      replaced = true;
      execFileSync(codex, ["plugin", "add", pluginId], { stdio: "inherit" });
    } catch (error) {
      try {
        if (replaced) await rename(current, next);
        await rename(previous, current);
      } catch {
        preserveStaging = true;
        throw Error(`無法復原市集套件，上一版仍位於 ${previous}。`, { cause: error });
      }
      throw error;
    }

    console.log("BBGU 已更新。請在新的 Codex 對話載入同一個 BBGU。");
  } finally {
    if (!preserveStaging) await rm(staging, { recursive: true });
  }
}

try {
  const lock = await reserveBrowser();
  try {
    if (offlineActive()) throw Error("請先由本人結束 BBGU 離線驗收，再更新安裝。");
    const parent = join(homedir(), ".bbgu");
    privatePath(parent, true);
    const shared = join(parent, "shared");
    await mkdir(shared, { recursive: true, mode: 0o700 });
    privatePath(shared, true);
    await update();
  } finally { lock.close(); }
} catch (error) {
  if (error instanceof SessionInUseError) {
    console.error("請先完成現有案件並關閉 BBGU 專用 Chrome，再更新安裝。");
  } else if (error.code === "EEXIST" && error.path?.endsWith("/.bbgu-update")) {
    console.error("BBGU 市集已有更新在進行，或上一次更新留下待復原的 .bbgu-update 目錄。");
  } else {
    console.error(error.message);
  }
  process.exitCode = 1;
}
