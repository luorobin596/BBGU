import { createInterface } from "node:readline/promises";
import { z } from "zod";
import type { CaseStore } from "../records/store.js";
import { findInstitutionInput, findShiftInput, institutionUpdate, shiftUpdate, settingRequest,
  settingSummary } from "../records/settings.js";

export async function runSettingsCommand(store: CaseStore, command: string, input: unknown,
  confirm: (summary: string, requestId: string) => Promise<boolean>) {
  const settings = store.settings;
  switch (command) {
    case "find-institution": {
      const candidates = settings.findInstitution(findInstitutionInput.parse(input));
      return candidates.length === 1 ? { status: "ok", institution: candidates[0] } :
        { status: candidates.length ? "ambiguous" : "not_found", candidates };
    }
    case "find-shift": {
      const { locations, shifts } = settings.findShift(findShiftInput.parse(input));
      if (locations.length !== 1) return { status: locations.length ? "ambiguous" : "not_found", candidates: locations };
      return shifts.length === 1 ? { status: "ok", locationId: locations[0].locationId, shift: shifts[0] } :
        { status: shifts.length ? "ambiguous" : "not_found", locationId: locations[0].locationId, candidates: shifts };
    }
    case "propose-institution":
    case "propose-shift": {
      const pending = command === "propose-institution" ? settings.proposeInstitution(institutionUpdate.parse(input)) :
        settings.proposeShift(shiftUpdate.parse(input));
      return pending ? { status: "pending_approval", requestId: pending.requestId, change: pending.change,
        summary: settingSummary(pending.change) } : { status: "institution_unconfirmed" };
    }
    case "result": {
      const { requestId } = settingRequest.parse(input);
      const change = settings.result(requestId);
      return change ? { status: "applied", requestId, change } : { status: "no_committed_result", requestId };
    }
    case "apply": {
      const { requestId } = settingRequest.parse(input);
      const claimed = settings.claim(requestId);
      if (!claimed) return { status: "not_applied", requestId, code: "request_closed" };
      if (!await confirm(settingSummary(claimed.pending.change), requestId))
        return { status: "not_applied", requestId, code: "declined" };
      try { settings.apply(claimed.grant); }
      catch { return { status: "not_applied", requestId, code: "write_rejected" }; }
      return { status: "applied", requestId, change: settings.result(requestId) };
    }
    default: throw Error("usage");
  }
}

export async function confirmSettings(summary: string, requestId: string) {
  if (!process.stdin.isTTY || !process.stderr.isTTY) throw Error("settings_terminal_required");
  const terminal = createInterface({ input: process.stdin, output: process.stderr });
  try {
    console.error(summary);
    return await terminal.question("請輸入完整請求識別碼核准 " + requestId + "：", { signal: AbortSignal.timeout(55_000) }) === requestId;
  } finally { terminal.close(); }
}
