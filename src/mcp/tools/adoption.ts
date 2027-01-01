import { randomUUID } from "node:crypto";
import type { Server } from "@modelcontextprotocol/sdk/server/index.js";
import type { RequestId } from "@modelcontextprotocol/sdk/types.js";
import { CaseStore, sameIntervals, type Interval } from "../../records/store.js";
import { checkKnownInstitution } from "../../workflows/institution-resolution.js";
import { validInterval } from "../../workflows/original-registration.js";
import { confirmedVisitIntervals, parseRegistration, resolveRegistration } from "../../workflows/register.js";
import { sameShift } from "../../workflows/check-shifts.js";
import type { z } from "zod";
import type { locationFields } from "../../records/location-schema.js";
import { toolResult } from "../tool-result.js";

type Candidate = { caseNumber: string | null; progress: string; submittedDate: string | null;
  intervals: Interval[]; verification: string; localId?: string };
type Evidence = { row: Candidate; expires: number };
const sessions = new WeakMap<Server, Map<string, Evidence>>();

export function beginSearch(server: Server) {
  const entries = new Map<string, Evidence>();
  sessions.get(server)?.clear();
  sessions.set(server, entries);
  return (row: Candidate) => {
    if (!row.caseNumber || row.localId || !["candidate","incomplete"].includes(row.verification) ||
        (row.progress === "未送審") !== (row.submittedDate === null)) return row;
    const candidateId = randomUUID();
    const expires = Date.now() + 600_000;
    entries.set(candidateId, { row: structuredClone(row), expires });
    setTimeout(() => entries.delete(candidateId), 600_000).unref();
    return { ...row, candidateId };
  };
}

export async function confirmAdoption(server: Server, input: {
  candidateId: string; caseNumber: string; adoptIntervals: Interval[]; institutionNames: string[]; bindLocalId?: string;
  institutionLocations?: z.infer<typeof locationFields>[];
}, callId: RequestId, signal: AbortSignal, open = () => new CaseStore()) {
  const { candidateId, caseNumber, adoptIntervals: intervals, institutionNames: names, bindLocalId } = input;
  const entries = sessions.get(server);
  const evidence = entries?.get(candidateId);
  const stale = () => toolResult({ status: "needs_verification" }, true);
  if (!entries || !evidence || evidence.expires <= Date.now() || evidence.row.caseNumber !== caseNumber) return stale();
  const { row } = evidence;
  const source = row.intervals.length ? "platform" : "user";
  if (names.length !== intervals.length || !intervals.every(validInterval) || !sameIntervals(intervals, intervals))
    return toolResult({ status: "invalid_input" }, true);
  if (input.institutionLocations && (input.institutionLocations.length !== intervals.length ||
      input.institutionLocations.some((location, index) => location.name !== names[index])))
    return toolResult({ status: "invalid_input" }, true);
  if (!input.institutionLocations && intervals.some((interval, index) => intervals.some((other, otherIndex) =>
    interval.institutionCode === other.institutionCode && names[index] !== names[otherIndex])))
    return toolResult({ status: "needs_input", fields: ["institutionLocations"] }, true);
  if (source === "platform" && !sameIntervals(row.intervals, intervals))
    return toolResult({ status: "needs_confirmation", portalIntervals: row.intervals });
  let store: CaseStore | undefined;
  try {
    store = open();
    if (store.findByNumber(caseNumber)) return toolResult({ status: "already_managed", caseNumber });
    const resolve = async () => {
      const locations = input.institutionLocations;
      if (!locations) {
        intervals.forEach((i,k) => checkKnownInstitution(store!, { code: i.institutionCode, name: names[k] }));
        return intervals;
      }
      const visits = intervals.map((i, k) => ({ ...locations[k], code: i.institutionCode, times: [{
        startDate: i.startAt.slice(0,10), startTime: i.startAt.slice(11).replace(":", ""),
        endDate: i.endAt.slice(0,10), endTime: i.endAt.slice(11).replace(":", ""),
      }] }));
      const groups = await resolveRegistration(parseRegistration(visits), store!, async () => { throw Error("missing_code"); }, true, true);
      const resolved = confirmedVisitIntervals(groups[0]);
      return intervals.map(i => resolved.find(r => sameShift(i, r))!);
    };
    const initial = await resolve();
    const knownIds = initial.map(i => i.location && store!.findLocations(i.institutionCode)
      .some(l => l.locationId === i.location!.locationId) ? i.location.locationId : undefined);
    const matches = store.adoptionMatches(intervals);
    const target = matches.find(m => m.localId === bindLocalId);
    if ((matches.length || bindLocalId) && !target)
      return toolResult({ status: "needs_confirmation", matches });
    entries.delete(candidateId);
    const message = [
      "是否將此案件納入 BBGU 管理？", "平台案號 " + caseNumber, row.progress, "送審日期 " + (row.submittedDate ?? "尚無"),
      source === "user" ? "平台缺明細，機構與時段依本人確認保存" : "機構代碼及時段已由平台核實",
      ...initial.map((i,k) => [names[k], i.institutionCode, i.location?.city, i.location?.district,
        i.location?.address, i.startAt, i.endAt].filter(Boolean).join(" / ")),
      target ? "綁定既有紀錄 " + target.createdAt + " " + target.localId : "新增本機紀錄",
    ].join("\n");
    const decision = await server.elicitInput({ mode: "form", message, requestedSchema: { type: "object", properties: {} } },
      { relatedRequestId: callId, signal, timeout: 55000 });
    if (decision.action !== "accept" || signal.aborted) return toolResult({ status: "not_applied" });
    if (sessions.get(server) !== entries || evidence.expires <= Date.now()) return stale();
    const current = await resolve();
    if (current.some((i, index) => {
      const id = i.location?.locationId;
      const exists = id && store!.findLocations(i.institutionCode).some(l => l.locationId === id);
      return knownIds[index] ? id !== knownIds[index] : !!exists;
    })) return stale();
    const localId = store.adoptCase({ ...row, caseNumber }, current, names, source, bindLocalId);
    return toolResult({ status: "adopted", localId, caseNumber, progress: row.progress,
      submittedDate: row.submittedDate, detailSource: source, intervals: current, institutionNames: names });
  } catch (error) {
    if (error instanceof Error && error.message === "institution_conflict")
      return toolResult({ status: "institution_conflict" }, true);
    return stale();
  } finally { store?.close(); }
}
