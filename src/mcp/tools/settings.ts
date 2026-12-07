import { spawn } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import type { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { ErrorCode, McpError, type CallToolResult, type RequestId } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import {
  findInstitutionInput, findShiftInput, institutionUpdate, settingRequest, shiftUpdate, type SettingGrant,
} from "../../records/settings.js";
import { CaseStore } from "../../records/store.js";
import type { Institution, InstitutionShift } from "../../records/institutions.js";
import { toolResult } from "../tool-result.js";

const writer = fileURLToPath(new URL("../../cli/settings-write.js", import.meta.url));
const endpoints = {
  bbgu_settings_find_institution: { input: findInstitutionInput, description: "按完整名稱、別名或代碼查詢已確認機構。" },
  bbgu_settings_find_shift: { input: findShiftInput, description: "按機構代碼及班別名稱或別名查詢已確認班別。" },
  bbgu_settings_propose_institution: { input: institutionUpdate, description: "提出機構別名設定。首次保存須提供已核對的機構資料。" },
  bbgu_settings_propose_shift: { input: shiftUpdate, description: "提出已確認機構的班別與別名設定。" },
  bbgu_settings_apply: { input: settingRequest, description: "在原對話請本人逐筆核准此設定請求。請使用回傳的 requestId。" },
  bbgu_settings_get_result: { input: settingRequest, description: "按 requestId 查回同一筆已提交的設定結果。" },
};
export const settingsTools = Object.entries(endpoints).map(([name, { input, description }]) => ({
  name, description, inputSchema: { type: "object" as const, ...z.toJSONSchema(input, { target: "draft-07", io: "input" }) },
}));
type SettingsName = keyof typeof endpoints;
export type SettingsOptions = { file: string; confirmationTimeout?: number };

function describeInstitution(institution: Institution | null) {
  if (!institution) return "尚無";
  return [institution.name, institution.code, institution.city, institution.district, institution.category,
    `別名 ${institution.aliases.join("、") || "無"}`].join(" / ");
}

function describeShift(shift: InstitutionShift | null) {
  return shift ? `${shift.name} ${shift.startTime}–${shift.endTime} / 別名 ${shift.aliases.join("、") || "無"}` : "尚無";
}

async function runWriter(file: string, grant: SettingGrant, signal: AbortSignal) {
  const child = spawn(process.execPath, [writer, file], {
    stdio: ["pipe", "ignore", "ignore"], windowsHide: true, signal,
    env: process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {},
  });
  const closed = once(child, "close");
  child.stdin.on("error", () => {});
  child.stdin.end(JSON.stringify(grant));
  await closed;
}

export function isSettingsTool(name: string): name is SettingsName {
  return Object.hasOwn(endpoints, name);
}

export async function callSettings(
  server: Server, options: SettingsOptions | undefined, name: SettingsName, args: unknown,
  callId: RequestId, signal: AbortSignal,
): Promise<CallToolResult> {
  if (!endpoints[name].input.safeParse(args).success) return toolResult({ status: "invalid_input" }, true);
  if (!options) return toolResult({ status: "host_unverified" }, true);
  let store: CaseStore | undefined;
  try {
    store = new CaseStore(options.file);
    const { settings } = store;
    switch (name) {
      case "bbgu_settings_find_institution": {
        const matches = settings.findInstitution(findInstitutionInput.parse(args));
        if (matches.length !== 1) return toolResult({ status: matches.length ? "ambiguous" : "not_found" });
        return toolResult({ status: "ok", institution: matches[0] });
      }
      case "bbgu_settings_find_shift": {
        const matches = settings.findShift(findShiftInput.parse(args));
        if (matches.length !== 1) return toolResult({ status: matches.length ? "ambiguous" : "not_found" });
        return toolResult({ status: "ok", shift: matches[0] });
      }
      case "bbgu_settings_propose_institution": {
        const pending = settings.proposeInstitution(institutionUpdate.parse(args));
        if (!pending) return toolResult({ status: "institution_unconfirmed" }, true);
        const { requestId, change } = pending;
        return toolResult({ status: "pending_approval", requestId, change });
      }
      case "bbgu_settings_propose_shift": {
        const pending = settings.proposeShift(shiftUpdate.parse(args));
        if (!pending) return toolResult({ status: "institution_unconfirmed" }, true);
        const { requestId, change } = pending;
        return toolResult({ status: "pending_approval", requestId, change });
      }
      case "bbgu_settings_get_result": {
        const { requestId } = settingRequest.parse(args);
        const change = settings.result(requestId);
        return change ? toolResult({ status: "applied", requestId, change })
          : toolResult({ status: "no_committed_result", requestId });
      }
      case "bbgu_settings_apply": {
        const { requestId } = settingRequest.parse(args);
        const notApplied = (code: string) => toolResult({ status: "not_applied", requestId, code });
        const claimed = settings.claim(requestId);
        if (!claimed) return notApplied("request_closed");
        const { grant, pending: { change, expiresAt } } = claimed;
        const institution = change.kind === "institution" ? change.after : change.institution;
        const [before, after] = change.kind === "institution"
          ? [describeInstitution(change.before), describeInstitution(change.after)]
          : [describeShift(change.before), describeShift(change.after)];
        let decision;
        try {
          decision = await server.elicitInput({
            mode: "form",
            message: [`核准設定變更 ${requestId}`, `機構 ${institution.name} (${institution.code})`,
              `原值 ${before}`, `新值 ${after}`].join("\n"),
            requestedSchema: { type: "object", properties: {} },
          }, { relatedRequestId: callId, signal, timeout: Math.min(options.confirmationTimeout ?? 55_000, expiresAt - Date.now()) });
        } catch (error) {
          const timedOut = error instanceof McpError && error.code === ErrorCode.RequestTimeout;
          return notApplied(timedOut ? "confirmation_timeout" : "confirmation_failed");
        }
        if (decision.action === "decline") return notApplied("declined");
        if (decision.action !== "accept" || signal.aborted) return notApplied("cancelled");
        try {
          await runWriter(options.file, grant, signal);
        } catch {
          // A committed result remains authoritative if the writer's reply was lost.
        }
        const committed = settings.result(requestId);
        return committed ? toolResult({ status: "applied", requestId, change: committed }) : notApplied("write_rejected");
      }
    }
    return toolResult({ status: "invalid_input" }, true);
  } catch {
    return toolResult({ status: "failed" }, true);
  } finally {
    store?.close();
  }
}
