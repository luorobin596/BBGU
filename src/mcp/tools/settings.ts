import { spawn } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import type { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { ErrorCode, McpError, type CallToolResult, type RequestId } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import {
  findInstitutionInput, findShiftInput, institutionUpdate, settingRequest, shiftUpdate, settingSummary, type SettingGrant,
} from "../../records/settings.js";
import { CaseStore } from "../../records/store.js";
import { toolResult } from "../tool-result.js";

const writer = fileURLToPath(new URL("../../cli/settings-write.js", import.meta.url));
const endpoints = {
  bbgu_settings_find_institution: { input: findInstitutionInput, description: "按完整名稱、別名、代碼或 locationId 查詢常用地點。多筆時回傳候選供本人選定。" },
  bbgu_settings_find_shift: { input: findShiftInput, description: "先以 locationId 或唯一代碼選定地點，再查班別正式名稱或別名。" },
  bbgu_settings_propose_institution: { input: institutionUpdate, description: "以 operation=add 提出新增地點，或以 locationId 提出修改。首次保存須提供已核對的完整地點資料。" },
  bbgu_settings_propose_shift: { input: shiftUpdate, description: "提出指定 locationId 的班別與別名設定。舊代碼僅在唯一時適用。" },
  bbgu_settings_apply: { input: settingRequest, description: "在原對話請本人逐筆核准此設定請求。請使用回傳的 requestId。" },
  bbgu_settings_get_result: { input: settingRequest, description: "按 requestId 查回同一筆已提交的設定結果。" },
};
export const settingsTools = Object.entries(endpoints).map(([name, { input, description }]) => ({
  name, description, inputSchema: { type: "object" as const, ...z.toJSONSchema(input, { target: "draft-07", io: "input" }) },
}));
type SettingsName = keyof typeof endpoints;
export type SettingsOptions = { file: string; confirmationTimeout?: number };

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
        if (matches.length !== 1) return toolResult({ status: matches.length ? "ambiguous" : "not_found",
          ...(matches.length ? { candidates: matches } : {}) });
        const institution = matches[0];
        return toolResult({ status: "ok", institution: { ...institution,
          category: institution.kind === "medical" ? "醫事機構" : "非醫事機構" } });
      }
      case "bbgu_settings_find_shift": {
        const { locations, shifts } = settings.findShift(findShiftInput.parse(args));
        if (locations.length !== 1) return toolResult({ status: locations.length ? "ambiguous" : "not_found",
          ...(locations.length ? { candidates: locations } : {}) });
        if (shifts.length !== 1) return toolResult(shifts.length
          ? { status: "ambiguous", locationId: locations[0].locationId, candidates: shifts } : { status: "not_found" });
        return toolResult({ status: "ok", locationId: locations[0].locationId, shift: shifts[0] });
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
        let decision;
        try {
          decision = await server.elicitInput({
            mode: "form",
            message: `核准設定變更 ${requestId}\n${settingSummary(change)}`,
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
