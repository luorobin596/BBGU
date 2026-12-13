import { fork } from "node:child_process";
import { randomUUID } from "node:crypto";
import type { Server } from "@modelcontextprotocol/sdk/server/index.js";
import type { RequestId } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { reportInput } from "../../cli/register-report.js";
import { toolResult } from "../tool-result.js";

export const reportTool = {
  name: "bbgu_register_report",
  description: "本人明確回報送出成功選審核中，暫不送出選未送審。使用原啟動識別碼及從 1 起算的組別。",
  inputSchema: z.toJSONSchema(reportInput, { target: "draft-07" }) as { type: "object" },
};

export async function callReport(server: Server, enabled: boolean, args: unknown, callId: RequestId, signal: AbortSignal) {
  const parsed = reportInput.safeParse(args);
  if (!parsed.success) return toolResult({ status: "invalid_input" }, true);
  if (!enabled) return toolResult({ status: "host_unverified" }, true);
  const input = parsed.data;
  try {
    const decision = await server.elicitInput({ mode: "form",
      message: `確認保存本人回報？請求 ${randomUUID()}\n登錄 ${input.launchId} 第 ${input.group} 組，進度「${input.progress}」`,
      requestedSchema: { type: "object", properties: {} },
    }, { relatedRequestId: callId, signal, timeout: 55_000 });
    if (signal.aborted || decision.action !== "accept") return toolResult({ status: "not_applied" });
    const child = fork(new URL("../../cli/register-report.js", import.meta.url), [], {
      execArgv: [], stdio: ["ignore", "ignore", "ignore", "ipc"], env: { PATH: "/usr/bin:/bin" },
    });
    const result = await new Promise<unknown>((resolve, reject) => {
      child.once("message", resolve);
      child.once("error", reject);
      child.once("exit", () => reject(Error("worker_stopped")));
      child.send(input);
    });
    return toolResult(z.union([z.strictObject({ status: z.literal("needs_verification") }),
      z.strictObject({ status: z.literal("recorded"), localId: z.uuid(), progress: z.literal(input.progress) })]).parse(result));
  } catch { return toolResult({ status: "needs_verification" }, true); }
}
