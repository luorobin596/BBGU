import { installedEndpoint } from "../../shared/runtime.js";
import { sharedOperation } from "../../cli/shared.js";
import { queryConnection } from "../query-connection.js";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import type { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { ErrorCode, McpError, type RequestId } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { CaseStore } from "../../records/store.js";
import type { RegisterLaunchGrant } from "../../records/register-launches.js";
import { launchInput, launchReceiptInput, parseLaunchInput } from "../../workflows/register-launch-input.js";
import { toolResult } from "../tool-result.js";
import { checkKnownInstitutions, LocationResolutionError } from "../../workflows/institution-resolution.js";
import { registrationDetails } from "../../workflows/register.js";

const followUp = "請在對話中詢問本人：「送出申請後請回來告訴我。你有成功送出申請了嗎？」本人明確回答後用 bbgu_register_report 逐組保存進度。";

function launchResult(receipt: Record<string, unknown>) {
  const reply = toolResult(receipt);
  if (receipt.status === "accepted") {
    let guidance = "完成本次操作後請關閉專用 Chrome 視窗。";
    try {
      if (installedEndpoint()) guidance = "共用模式下，完成本筆後請關閉預覽分頁並保留其他分頁，全部完成後再關閉專用視窗。";
    } catch { /* A receipt remains readable if the installation changed. */ }
    reply.content.push({ type: "text", text: guidance + followUp });
  }
  return reply;
}

export const registerLaunchTool = {
  name: "bbgu_register_launch",
  description: "沿用唯一完整的已保存或本次已確認機構，其他機構先公開查找並請本人確認全名、縣市、行政區、類別與代碼。逐項請本人核准正式站登錄及本機保存，再交給本機 CLI。收到 accepted 時，共用模式完成本筆後可關閉預覽分頁並保留其他分頁，全部完成後再關閉專用視窗。" + followUp,
  inputSchema: z.toJSONSchema(launchInput, { target: "draft-07" }) as { type: "object" },
};
export const registerLaunchReceiptTool = {
  name: "bbgu_register_launch_receipt",
  description: "在回覆中斷時查回原本機識別碼的啟動回執。收到 accepted 且尚未確認送件時，" + followUp,
  inputSchema: z.toJSONSchema(launchReceiptInput, { target: "draft-07" }) as { type: "object" },
};

const worker = fileURLToPath(new URL("../../cli/register-launch.js", import.meta.url));

export function dispatchRegisterLaunch(grant: RegisterLaunchGrant) {
  const child = spawn(process.execPath, [worker], {
    detached: true, stdio: ["pipe", "ignore", "ignore"],
    env: { PATH: "/usr/bin:/bin:/usr/sbin:/sbin" },
  });
  let failed = false;
  child.on("error", () => { failed = true; });
  child.stdin.on("error", () => { failed = true; });
  child.stdin.end(JSON.stringify(grant));
  child.unref();
  return () => failed || child.exitCode !== null || child.signalCode !== null;
}

type LaunchOptions = {
  createStore: () => CaseStore;
  dispatch?: typeof dispatchRegisterLaunch;
  confirmationTimeout?: number;
  handoffTimeout?: number;
};
export type RegisterLaunchOptions = LaunchOptions;

function approvalSummary(groups: ReturnType<typeof registrationDetails>) {
  return groups.flatMap((group, index) => group.flatMap(visit => [
    [`第 ${index + 1} 組`, visit.name, visit.code ?? "代碼待正式站核對", visit.city, visit.district,
      visit.kind === "medical" ? "醫事機構" : visit.kind === "other" ? "非醫事機構" : undefined]
      .filter(Boolean).join(" / "),
    ...(visit.address ? ["地址 " + visit.address] : []),
    ...(visit.distinctLocation ? ["本人確認為另一地點"] : []),
    ...visit.times.map(t => `${t.startDate} ${t.startTime} 至 ${t.endDate} ${t.endTime}`),
  ])).join("\n");
}

export async function callRegisterLaunch(server: Server, options: LaunchOptions | undefined,
  name: string, args: unknown, callId: RequestId, signal: AbortSignal) {
  let request: ReturnType<typeof parseLaunchInput> | undefined;
  let localId: string;
  try {
    if (name === registerLaunchReceiptTool.name) {
      ({ localId } = launchReceiptInput.parse(args));
    } else {
      request = parseLaunchInput(args);
      localId = request.localId ?? randomUUID();
    }
  } catch {
    return toolResult({ status: "invalid_input" }, true);
  }
  if (!options) return toolResult({ status: "host_unverified" }, true);

  let store: CaseStore | undefined;
  try {
    store = options.createStore();
    const launches = store.registerLaunches;
    const receipt = launches.receipt(localId, request?.snapshot);
    if (!request || receipt.status === "accepted" || receipt.status === "request_mismatch") return launchResult(receipt);
    if (receipt.status !== "not_found") return toolResult({ status: "request_closed", localId });
    let details: ReturnType<typeof registrationDetails>;
    try {
      checkKnownInstitutions(store, request.groups.flat());
      details = registrationDetails(request.groups.map(group => group.map(visit => ({ ...visit,
        times: visit.times.map(time => ({ ...time })) }))), store);
    }
    catch (error) {
      if (error instanceof LocationResolutionError) return toolResult({ status: "needs_institution_confirmation",
        reason: error.message, candidates: error.candidates }, true);
      if (error instanceof Error && error.message === "institution_conflict") return toolResult({ status: "institution_conflict" }, true);
      if (error instanceof Error && ["incomplete_institution", "ambiguous_location"].includes(error.message))
        return toolResult({ status: "needs_institution_confirmation" }, true);
      throw error;
    }

    const grant = launches.begin(localId, request.snapshot, Date.now() + 5 * 60_000);
    if (!grant) return toolResult({ status: "request_closed", localId });
    try {
      const summary = approvalSummary(details);
      for (const action of ["啟動正式站網頁自動化", "保存本次登錄申請至本機"]) {
        if (signal.aborted) return toolResult({ status: "cancelled", localId });
        const decision = await server.elicitInput({
          mode: "form",
          message: `核准${action}\n${localId}\n${summary}`,
          requestedSchema: { type: "object", properties: {} },
        }, { relatedRequestId: callId, signal, timeout: options.confirmationTimeout ?? 55_000 });
        if (decision.action === "decline") return toolResult({ status: "declined", localId });
        if (decision.action !== "accept" || signal.aborted) return toolResult({ status: "cancelled", localId });
      }

      const shared = !options.dispatch && await sharedOperation("register", grant, grant.localId, signal);
      if (shared) {
        const committed = launches.receipt(localId);
        if (committed.status === "accepted") return launchResult(committed);
        return toolResult({ status: shared.status === "session_busy" ? "session_busy" :
          shared.status === "session_recovery_required" ? "session_recovery_required" : "handoff_failed", localId }, true);
      }
      const exited = options.dispatch ? options.dispatch(grant) : queryConnection(server).register(grant) ?? dispatchRegisterLaunch(grant);
      const until = Date.now() + (options.handoffTimeout ?? 5_000);
      do {
        const result = launches.receipt(localId);
        if (result.status === "accepted") return launchResult(result);
        if (exited() || signal.aborted) break;
        await delay(30);
      } while (Date.now() < until);
      launches.revoke(localId);
      const result = launches.receipt(localId);
      return launchResult(result.status === "accepted" ? result : { status: "handoff_failed", localId });
    } catch (error) {
      const timedOut = error instanceof McpError && error.code === ErrorCode.RequestTimeout;
      return toolResult({ status: timedOut ? "confirmation_timeout" : "launch_failed", localId }, true);
    } finally {
      launches.revoke(localId);
    }
  } catch {
    return toolResult({ status: "launch_failed", localId }, true);
  } finally {
    store?.close();
  }
}
