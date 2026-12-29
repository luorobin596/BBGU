import { homedir } from "node:os";
import { privatePath } from "../dist/shared/runtime.js";
import { reserveBrowser, SessionInUseError } from "../dist/browser/session.js";
import { offlineActive } from "../dist/shared/mode.js";
import { execFileSync } from "node:child_process";
import { mkdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { normalizeStagedDependencyCode, stageVerifiedMacosRegisterMarketplace } from "./package-openai.mjs";
import { codex, pluginId, installation, verify, writeState, readState,
  requireIdle, restoreAfterUpdate } from "./session-policy.mjs";

async function update() {
  const loc = installation();
  const { source, current } = loc;
  requireIdle(loc.parent);
  let before;
  try { before = verify(loc); }
  catch (error) {
    console.warn(error.message, "請核對 4.2 差異。");
    if (readState(loc.root).enabled !== false) writeState(loc.root, false);
  }
  const staging = join(source, ".bbgu-update");
  const previous = join(staging, "previous");
  await mkdir(staging, { mode: 0o700 });
  let preserveStaging = false;
  try {
    const next = await stageVerifiedMacosRegisterMarketplace(join(staging, "next"));
    execFileSync("npm", ["ci", "--prefix", next, "--omit=dev", "--ignore-scripts",
      "--prefer-offline", "--no-audit", "--no-fund", "--no-bin-links", "--logs-max=0"], { stdio: "inherit" });
    await normalizeStagedDependencyCode(join(next, "node_modules"));

    requireIdle(loc.parent);
    // Do not carry authorization into the marketplace or an interrupted replacement.
    const state = readState(loc.root);
    if (state.enabled === false) before = undefined;
    else writeState(loc.root, false);
    await rename(current, previous);
    let replaced = false;
    try {
      await rename(next, current);
      replaced = true;
      execFileSync(codex, ["plugin", "add", pluginId], { stdio: "inherit" });
      // Match the published JavaScript modes after Codex has copied the payload.
      await normalizeStagedDependencyCode(join(current, "node_modules"));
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

    try {
      const after = installation();
      requireIdle(after.parent);
      const restored = restoreAfterUpdate(before, after);
      console.log(restored ? "已核對 4.2 證據，已恢復共用。" : "共用維持停用。");
    } catch (error) {
      console.warn("無法保留共用資格，請核對 4.2 差異。", error.message);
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
