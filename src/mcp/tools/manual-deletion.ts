import { randomUUID } from "node:crypto";
import type { Server } from "@modelcontextprotocol/sdk/server/index.js";
import type { RequestId } from "@modelcontextprotocol/sdk/types.js";
import type { z } from "zod";
import { CaseStore, type MissingDraft } from "../../records/store.js";
import { progressScope, type missingReply, type manualInput } from "../../workflows/manual-deletion.js";
import { toolResult } from "../tool-result.js";

type Session = { pending?: { id: string; draft: MissingDraft; expires: number } };
const sessions = new WeakMap<Server, Session>();
const stale = () => toolResult({ status: "needs_verification" }, true);

// Only the most recent search on this MCP connection can authorize a local correction.
export function startDeletionCheck(server: Server) {
  const session: Session = {};
  sessions.set(server, session);
  return (draft: MissingDraft, facts?: Pick<z.infer<typeof missingReply>, "evidence" | "localHistory">) => {
    if (sessions.get(server) !== session) return stale();
    const id = randomUUID();
    session.pending = { id, draft: structuredClone(draft), expires: Date.now() + 600_000 };
    setTimeout(() => { delete session.pending; }, 600_000).unref();
    return toolResult({ status: "manual_deletion_check", source: "portal", manualDeletionId: id,
      ...facts, caseNumber: draft.caseNumber, intervals: draft.intervals,
      coverage: { checkedProgress: progressScope, matchCount: 0, listComplete: true },
      ...(draft.handoff && { operation: draft.handoff.operation }),
      message: "平台各進度均查無此案，本機尚未補記。" });
  };
}

export async function confirmManualDeletion(server: Server, input: z.infer<typeof manualInput>,
  callId: RequestId, signal: AbortSignal, open = () => new CaseStore()) {
  const session = sessions.get(server);
  const evidence = session?.pending;
  if (!session || !evidence || evidence.id !== input.manualDeletionId ||
      evidence.draft.caseNumber !== input.caseNumber || Boolean(evidence.draft.handoff) !== ("confirmRecheck" in input)) return stale();
  delete session.pending;
  const { draft, expires } = evidence;
  if (signal.aborted || expires <= Date.now()) return stale();
  try {
    const message = [
      draft.handoff ? "先前已交接原案刪除，平台各進度均查無此案。是否核准僅將本機原案補記為「已刪除」？" :
      "您已確認自行在平台刪除此案。是否核准僅將 BBGU 本機原案補記為「已刪除」？",
      "保留歷史並解除此案的防重限制，不會操作政府平台或重新登錄。",
      "案件編號 " + draft.caseNumber,
      ...draft.intervals.map(i => [i.institutionCode, i.startAt, i.endAt].join(" / ")),
    ].join("\n");
    const approval = await server.elicitInput({ mode: "form", message,
      requestedSchema: { type: "object", properties: {} } }, { relatedRequestId: callId, signal, timeout: 55_000 });
    if (approval.action !== "accept" || signal.aborted) return toolResult({ status: "not_applied" });
    if (sessions.get(server) !== session || expires <= Date.now()) return stale();
    const store = open();
    try { return toolResult(store.recordManualDeletion(draft)); }
    finally { store.close(); }
  } catch { return stale(); }
}
