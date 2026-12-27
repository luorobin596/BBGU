import { caseSummary } from "../../workflows/case-summary.js";
import { manualInput } from "../../workflows/manual-deletion.js";
import { confirmManualDeletion } from "./manual-deletion.js";
import { sharedOperation } from "../../cli/shared.js";
import { queryConnection } from "../query-connection.js";
import { fork } from "node:child_process";
import { randomUUID } from "node:crypto";
import type { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { ErrorCode, McpError, type RequestId } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { cancelInput, changeInput, parseRemoval } from "../../workflows/removal-input.js";
import { CaseStore } from "../../records/store.js";
import { toolResult } from "../tool-result.js";
import { checkKnownInstitutions } from "../../workflows/institution-resolution.js";

const cancelToolInput = cancelInput.extend({ confirmRecheck: z.literal(true).optional(), manualDeletionId: z.uuid().optional(), confirmedManualDeletion: z.literal(true).optional() });
const lookup = cancelInput.omit({ progress: true });
const receipt = z.strictObject({ requestId: z.uuid() });
const schema = (input: z.ZodObject) => z.toJSONSchema(input, { target: "draft-07" }) as { type: "object" };
export const removalTools = [
  { name: "bbgu_removal_lookup", description: "用於變更、刪除或撤案前定位本機原始申請。依案號、識別碼或日期比對，可加機構代碼。多筆時依 candidates 的順序列出案號、機構、支援起訖及進度，等本人選擇。選後以原條件加所選 localId 重新定位。唯一且進度明確時回傳本機識別碼及進度。識別碼只供工具使用，進度改變時停下核對。", inputSchema: schema(lookup) },
  { name: "bbgu_cancel", description: "準備整案刪除或申請撤案，最後確認由本人執行。完整查無後僅補記本機時傳 caseNumber、manualDeletionId，已有 operation 用 confirmRecheck=true，否則本人確認自行刪除後用 confirmedManualDeletion=true。另行核准，不重登。", inputSchema: schema(cancelToolInput) },
  { name: "bbgu_change", description: "沿用唯一完整的已保存或本次已確認機構，其他機構先公開查找並請本人確認全名、縣市、行政區、類別與代碼。needs_input 表示重登機構資料不足，confirmation_timeout 表示核准逾時尚未交付。核實本人移除原案後，沿用登入準備重新登錄。", inputSchema: schema(changeInput) },
  { name: "bbgu_removal_result", description: "依請求識別碼查回刪除、撤案或重新登錄的進度。本人取消平台撤案後可用原 requestId 作為案件查詢的 cancelledWithdrawalRequestId 核實，not_applied 表示該操作未生效。本機回執含原案關聯時提供案號與操作，deletion_unverified 表示已交接但尚缺刪除結果，可依原案號另查平台。portal_details_unreadable 表示無法完整讀取平台明細，portal_details_mismatch 表示平台與本機時段不一致，missing_confirmed_intervals 表示缺少可用的全案時段。", inputSchema: schema(receipt) },
];

export async function callRemoval(server: Server, enabled: boolean, name: string, args: unknown,
  callId: RequestId, signal: AbortSignal, open = () => new CaseStore()) {
  if (!enabled) return toolResult({ status: "host_unverified" }, true);
  if (name === "bbgu_removal_lookup") {
    const parsed = lookup.safeParse(args);
    if (!parsed.success) return toolResult({ status: "invalid_input" }, true);
    try { parseRemoval("cancel", parsed.data); }
    catch { return toolResult({ status: "invalid_input" }, true); }
    try {
      const store = open();
      try {
        const matches = store.matchingRegistrations(parsed.data);
        if (!matches.length) return toolResult({ status: "not_found" });
        if (matches.length > 1) {
          const candidates = matches.map(row => {
            const { caseNumber, progress, institutionNames, intervals } = caseSummary(store, row);
            return { localId: row.localId, caseNumber, progress, intervals: intervals.map(
              ({ institutionCode, startAt, endAt }, index) => ({
                institutionCode, institutionName: institutionNames?.[index] ?? null, startAt, endAt,
              })) };
          });
          return toolResult({ status: "needs_confirmation", candidates });
        }
        const { localId, progress } = matches[0];
        if (!progress || !["未送審", "審核中", "已核准"].includes(progress)) return toolResult({ status: "needs_confirmation" });
        return toolResult({ status: progress === "已核准" ? "approved_locked" : "located", localId, progress });
      } finally { store.close(); }
    } catch { return toolResult({ status: "failed" }, true); }
  }
  if (name === "bbgu_removal_result") {
    const parsed = receipt.safeParse(args);
    if (!parsed.success) return toolResult({ status: "invalid_input" }, true);
    try {
      const store = open();
      try { return toolResult(store.removalResult(parsed.data.requestId)); } finally { store.close(); }
    } catch { return toolResult({ status: "failed" }, true); }
  }
  if (name === "bbgu_cancel" && args && typeof args === "object" &&
      ("confirmRecheck" in args || "manualDeletionId" in args || "confirmedManualDeletion" in args)) {
    const manual = manualInput.safeParse(args);
    if (!manual.success) return toolResult({ status: "invalid_input" }, true);
    return confirmManualDeletion(server, manual.data, callId, signal, open);
  }
  const command = name === "bbgu_change" ? "change" : "cancel";
  let input;
  try { input = parseRemoval(command, args); } catch { return toolResult({ status: "invalid_input" }, true); }
  if (command === "change" || input.localId) {
    let store: CaseStore | undefined;
    try {
      store = open();
      if (input.localId) {
        const matches = store.matchingRegistrations(input);
        if (matches.length !== 1) return toolResult({ status: "needs_confirmation" });
        const { progress } = matches[0];
        if (progress === "已核准") return toolResult({ status: "approved_locked" });
        if (!input.progress || input.progress !== progress) return toolResult({ status: "needs_confirmation" });
      }
      if (command === "change") checkKnownInstitutions(store, [...(input.changes ?? []).map(change => change.replacement), ...(input.institutions ?? [])]);
    } catch (error) {
      return toolResult({ status: error instanceof Error && error.message === "institution_conflict" ? "institution_conflict" : "failed" }, true);
    } finally { store?.close(); }
  }
  const requestId = randomUUID();
  let dispatched = false;
  try {
    const actions = ["查詢並同步案件進度，未送審準備刪除，審核中準備申請撤案，所有支援時段均受影響。最後確認由你在 Chrome 操作。"];
    if (command === "change") actions.push("原案移除後啟動重新登錄，保留其他時段。", "保存重新登錄的申請資料至本機。");
    for (const action of actions) {
      if (signal.aborted) return toolResult({ status: "not_applied" });
      const decision = await server.elicitInput({ mode: "form", message: [action, requestId, JSON.stringify(input)].join("\n"),
        requestedSchema: { type: "object", properties: {} } }, { relatedRequestId: callId, signal, timeout: 55_000 });
      if (decision.action !== "accept" || signal.aborted) return toolResult({ status: "not_applied" });
    }
    dispatched = true;
    const shared = await sharedOperation(command, args, requestId, signal);
    if (shared) {
      if (shared.status === "accepted" && shared.requestId === requestId)
        return toolResult({ status: "accepted", requestId });
      return toolResult({ status: ["session_busy", "session_recovery_required", "not_applied"].includes(shared.status)
        ? shared.status : "needs_verification", requestId }, true);
    }
    if (await queryConnection(server).remove(command, requestId, input))
      return toolResult({ status: "accepted", requestId });
    const worker = fork(new URL("../../cli/index.js", import.meta.url), [command, "--input", "-"], {
      execArgv: [], detached: true, stdio: ["pipe", "ignore", "ignore", "ipc"], env: { PATH: "/usr/bin:/bin" },
    });
    await new Promise<void>((resolve, reject) => {
      worker.once("error", reject);
      worker.stdin!.once("error", reject);
      worker.once("disconnect", () => reject(Error("disconnected")));
      worker.once("message", message => message === requestId ? resolve() : reject(Error("unexpected_reply")));
      worker.stdin!.end(JSON.stringify({ requestId, input }));
    });
    if (worker.connected) worker.disconnect();
    worker.unref();
    return toolResult({ status: "accepted", requestId });
  } catch (error) {
    if (!dispatched) return toolResult({ status: error instanceof McpError && error.code === ErrorCode.RequestTimeout
      ? "confirmation_timeout" : "not_applied" }, true);
    return toolResult({ status: "needs_verification", requestId }, true);
  }
}
