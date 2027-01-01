import { CaseStore } from "../../records/store.js";
import { missingReply, coverage } from "../../workflows/manual-deletion.js";
import { localQueryHistory, queryEvidence } from "../../workflows/query-evidence.js";
import { startDeletionCheck } from "./manual-deletion.js";
import { beginSearch, confirmAdoption } from "./adoption.js";
import { demoInput } from "../../shared/acceptance.js";
import type { Endpoint } from "../../shared/transport.js";
import { submitOffline } from "../../cli/shared.js";
import { sharedOperation } from "../../cli/shared.js";
import { queryConnection } from "../query-connection.js";
import { z } from "zod";
import type { Server } from "@modelcontextprotocol/sdk/server/index.js";
import type { RequestId } from "@modelcontextprotocol/sdk/types.js";
import { validateQueryRequest } from "../../workflows/query-command.js";
import { queryFailure } from "../../cli/query-failure.js";
import { toolResult } from "../tool-result.js";
import { locationFields, locationSnapshot } from "../../records/location-schema.js";

const progress = z.enum(["未送審", "審核中", "已核准", "不核准", "退回", "註銷", "申請撤案"]);
const field = z.string().trim().min(1).max(128);
const interval = z.strictObject({ institutionCode: field, startAt: field, endAt: field });
const displayedInterval = interval.extend({ location: locationSnapshot.optional() });
const input = z.strictObject({
  category: z.enum(["register", "change", "cancel"]), progress: z.array(progress).min(1).max(7).optional(),
  startTime: z.string().optional(), endTime: z.string().optional(),
  forCancellation: z.boolean().optional(), localId: z.uuid().optional(),
  caseNumber: field.optional(), dates: z.strictObject({ from: z.iso.date(), to: z.iso.date() }).optional(),
  institutionName: field.optional(), locationId: z.uuid().optional(),
  institutionCode: z.string().trim().regex(/^[A-Za-z0-9-]{1,32}$/).optional(), forceRefresh: z.boolean().optional(), localOnly: z.boolean().optional(),
  cancelledWithdrawalRequestId: z.uuid().optional().describe(
    "本人已在平台取消撤案時，提供原撤案或變更 requestId，搭配 register、案號、intent=status 及 forceRefresh=true。查證仍審核中後更新該次回執為 not_applied。"),
  candidateId: z.uuid().optional(), bindLocalId: z.uuid().optional(),
  institutionNames: z.array(field.regex(/^[^\p{Cc}\p{Cf}]+$/u)).min(1).max(100).optional(),
  institutionLocations: z.array(locationFields).min(1).max(100).optional(),
  intent: z.enum(["status", "discover", "adopt"]).optional().describe(
    "依對話已確定的操作方式填寫。status 用於向平台核對特定既有案件的進度，discover 用於依條件搜尋平台案件，adopt 用於將選定案件納入本機管理。" +
    "僅提供日期詢問申請進度且查詢方式未明時，省略 intent，先比對本機紀錄。"
  ),
  adoptIntervals: z.array(interval).min(1).max(100).optional(),
});
const reply = z.union([queryFailure, missingReply, z.strictObject({
  status: z.enum(["ok", "pending_verification", "approved_locked", "needs_confirmation", "needs_input"]), source: z.enum(["local", "portal"]),
  coverage: coverage.optional(), evidence: queryEvidence.optional(), localHistory: localQueryHistory.optional(),
  incompleteList: z.boolean().optional(), missingDetails: z.number().int().positive().optional(),
  choices: z.array(z.enum(["status", "discover"])).optional(),
  cases: z.array(z.strictObject({ localId: z.uuid().optional(), caseNumber: field.nullable(), progress: field,
    progressVerified: z.literal(true).optional(), detailSource: z.enum(["local","user","platform"]).optional(), institutionNames: z.array(field.nullable()).optional(),
    portalIntervals: z.array(displayedInterval).optional(), submittedDate: z.iso.date().nullable(),
    intervals: z.array(displayedInterval), verification: z.enum(["known", "candidate", "incomplete"]) })),
})]);
export const queryTool = { name: "bbgu_case_query", description: "查詢報備支援案件，包含登錄後查案號、確認是否保存及詢問能否取消。僅查本機傳 localOnly=true，亦支援平台查證、期間搜尋及納管。回傳案件編號、進度、送審日期、機構及起訖時間。沿用唯一完整的已保存或本次已確認機構，其他機構先公開查找並請本人確認全名、縣市、行政區、類別與代碼。先查本機案件；needs_confirmation 含 choices 時詢問本人查既有案狀態或搜尋期間其他案件，再傳 intent。progressVerified=true 表示平台已核實案號、進度與送審日，verification 僅描述明細。本機預填須標示來源，平台僅有三欄時可由本人核實機構及全案時段，以 intent=adopt、candidateId、institutionNames、adoptIntervals 及本人最終核准納管，平台缺明細時標示本人核實。原案號搭配 intent=status、forceRefresh=true 且省略 progress 可查核各進度。evidence 說明本次查詢範圍與結果，localHistory 提供該案本機歷史回執。forCancellation 僅定位刪除前狀態。manual_deletion_check 表示完整查無，operation 表示有待核實的原操作，補記另需核准。保留專用 Chrome 可接續操作。",
  inputSchema: z.toJSONSchema(input, { target: "draft-07" }) as { type: "object" } };

type Failure = z.infer<typeof queryFailure>;

export function queryError({ stage, reason, evidence }: Failure) {
  const result = toolResult({ status: "failed", stage, reason, ...(evidence && { evidence }) }, true);
  result.content.push({ type: "text", text: "查詢停止於「" + stage + "」，原因為「" + reason + "」。請向本人回報這兩項，無法據此判定案件進度。" });
  return result;
}

export async function callQuery(server: Server, enabled: boolean, args: unknown, callId: RequestId, signal: AbortSignal,
  fixture?: Endpoint, dispatchOffline = submitOffline, open = () => new CaseStore()) {
  if (fixture && !demoInput.safeParse(args).success) return toolResult({ status: "offline_only" }, true);
  const parsed = input.safeParse(args);
  if (!parsed.success) return toolResult({ status: "invalid_input" }, true);
  const { cancelledWithdrawalRequestId, ...payload } = parsed.data;
  const { candidateId, bindLocalId, institutionNames, institutionLocations, ...query } = payload;
  if (cancelledWithdrawalRequestId && (query.category !== "register" || !query.caseNumber ||
      query.intent !== "status" || !query.forceRefresh || query.progress))
    return toolResult({ status: "invalid_input" }, true);
  if (query.intent !== "adopt" && (candidateId || bindLocalId || institutionNames || institutionLocations))
    return toolResult({ status: "invalid_input" }, true);
  try { validateQueryRequest(query); } catch (error) {
    return toolResult({ status: error instanceof Error && error.message === "missing_query_key" ? "needs_input" : "invalid_input" }, true);
  }
  if (!enabled) return toolResult({ status: "host_unverified" }, true);
  if (query.intent === "adopt") {
    if (!candidateId || !institutionNames || query.category !== "register" || !query.caseNumber || !query.adoptIntervals)
      return toolResult({ status: "needs_input" }, true);
    return confirmAdoption(server, { candidateId, bindLocalId, institutionNames, caseNumber: query.caseNumber,
      adoptIntervals: query.adoptIntervals, institutionLocations }, callId, signal);
  }
  const remember = beginSearch(server);
  const offerDeletion = startDeletionCheck(server);
  try {
    const approval = await server.elicitInput({ mode: "form",
      message: fixture ? "BBGU 離線驗收。核准查詢虛構案件 DEMO-001 及更新驗收資料庫？" : cancelledWithdrawalRequestId ?
        "確認本人已取消撤案，核准查詢平台及同步進度，若仍審核中將原操作記為未生效？\n" + JSON.stringify(parsed.data)
        : query.localOnly ? "核准僅查本機案件紀錄？\n" + JSON.stringify(parsed.data) : "核准本次案件查詢及核實後的本機進度更新？\n" + JSON.stringify(parsed.data),
      requestedSchema: { type: "object", properties: {} },
    }, { relatedRequestId: callId, signal, timeout: 55_000 });
    if (approval.action !== "accept" || signal.aborted) return toolResult({ status: "not_applied" });
  } catch { return queryError({ status: "failed", stage: "查詢授權", reason: "未取得核准" }); }
  try {
    if (fixture) {
      const data = await dispatchOffline(fixture, parsed.data, signal);
      const offline = z.strictObject({
        status: z.literal("ok"), source: z.literal("offline"), reused: z.boolean(),
        cases: z.array(z.strictObject({ localId: z.uuid(), progress: z.literal("審核中"), submittedDate: z.iso.date() })).length(1),
      }).safeParse(data);
      if (offline.success) return toolResult(offline.data);
      const status = ["session_busy", "session_recovery_required", "offline_only", "not_applied"].includes(data.status)
        ? data.status : "needs_verification";
      return toolResult({ status, source: "offline" }, true);
    }
    const shared = await sharedOperation("case-query", payload, undefined, signal);
    if (shared && ["session_busy", "session_recovery_required", "needs_verification", "not_applied"].includes(shared.status))
      return toolResult({ status: shared.status }, true);
    const data = reply.safeParse(shared ?? await queryConnection(server).query(payload));
    if (!data.success) return queryError({ status: "failed", stage: "接收查詢結果", reason: "回覆格式不符" });
    const result = data.data;
    if (result.status === "failed") return queryError(result);
    if (result.status === "manual_deletion_check") {
      if (signal.aborted || query.category !== "register" || query.forCancellation || query.progress ||
          (query.caseNumber && query.caseNumber !== result.draft.caseNumber) ||
          (query.localId && query.localId !== result.draft.localId)) return toolResult({ status: "needs_verification" }, true);
      const { evidence, localHistory } = result;
      if (evidence.caseNumber !== result.draft.caseNumber || evidence.outcome !== "not_found" ||
          !evidence.caseOnly || !evidence.listComplete || evidence.matchCount ||
          !progress.options.every(p => evidence.checkedProgress.includes(p))) return toolResult({ status: "needs_verification" }, true);
      return offerDeletion(result.draft, { evidence, localHistory });
    }
    if (cancelledWithdrawalRequestId && !signal.aborted && result.status === "ok" && result.source === "portal" &&
        !result.incompleteList && result.cases.length === 1) {
      const row = result.cases[0];
      if (row.localId && row.progressVerified && row.caseNumber && row.caseNumber === query.caseNumber &&
          row.progress === "審核中" && row.submittedDate) {
        const store = open();
        try { store.confirmCancelledWithdrawal(cancelledWithdrawalRequestId, row.localId, row.caseNumber, row.submittedDate); }
        finally { store.close(); }
      }
    }
    const response = toolResult(result.source === "portal" && query.category === "register" &&
      !query.forCancellation && !result.incompleteList ? { ...result, cases: result.cases.map(remember) } : result);
    if (shared?.source === "portal" || queryConnection(server).reusable) response.content.push({ type: "text",
      text: shared ? "共用模式下，保留專用 Chrome 可跨對話接續，全部完成後再自行關窗。" : "保留專用 Chrome 可在本連線接續操作，全部完成後再自行關窗。" });
    if (result.missingDetails) response.content.push({ type: "text",
      text: "平台有查詢結果，其中 " + result.missingDetails + " 筆缺少可核對的機構及時段明細。尚無法確認是否為指定班次。" });
    return response;
  } catch (error) {
    if (error instanceof Error && error.message === "session_busy") return toolResult({ status: "session_busy" }, true);
    return queryError({ status: "failed", stage: "接收查詢結果", reason: "查詢程序中斷" });
  }
}
