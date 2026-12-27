import { validateVisits, type Visit } from "../browser/register.js";
import type { CaseStore, Interval } from "../records/store.js";
import { checkShifts, type SearchRegistrations } from "./check-shifts.js";
import { checkKnownInstitution } from "./institution-resolution.js";

type Times = Visit["times"][number];
type RequestedTime = Times | (Partial<Times> & { date: string; shift: string });
type RequestedVisit = Omit<Visit, "times"> & { times: RequestedTime[] };
type ConfirmedVisit = Visit & { code: string };
type Fields = Record<string, unknown>;

function fields(value: unknown, allowed: string[]): Fields {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw Error("invalid_visits");
  const record = value as Fields;
  if (["attachment", "attachments"].some(key => Object.hasOwn(record, key))) throw Error("unsupported_attachment");
  if (Object.hasOwn(record, "recurrence") || (record.mode !== undefined && record.mode !== "持續"))
    throw Error("unsupported_register_mode");
  if (Object.keys(record).some(key => !allowed.includes(key) && key !== "mode")) throw Error("invalid_visits");
  return record;
}

function optionalText(value: unknown) {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || !value.trim()) throw Error("invalid_visits");
  return value.trim();
}

function entries(value: unknown): unknown[] {
  if (!Array.isArray(value) || !value.length) throw Error("invalid_visits");
  return value;
}

export function parseRegistration(input: unknown): RequestedVisit[][] {
  const groups = Array.isArray(input) ? [input] : entries(fields(input, ["groups"]).groups);
  return groups.map(group => entries(group).map(value => {
    const request = fields(value, ["name", "code", "city", "district", "kind", "times"]);
    const name = optionalText(request.name);
    const kind = optionalText(request.kind);
    if (!name || (kind !== undefined && kind !== "medical" && kind !== "other")) throw Error("invalid_visits");
    const times = entries(request.times).map(value => {
      const time = fields(value, ["date", "shift", "startDate", "startTime", "endDate", "endTime"]);
      const supplied = {
        startDate: optionalText(time.startDate), startTime: optionalText(time.startTime),
        endDate: optionalText(time.endDate), endTime: optionalText(time.endTime),
      };
      const date = optionalText(time.date);
      const shift = optionalText(time.shift);
      if (date && shift) {
        validateVisits([{ name, times: [{ startDate: date, endDate: date, startTime: "0000", endTime: "0001" }] }]);
        return { ...supplied, date, shift };
      }
      if (date || shift || !supplied.startDate || !supplied.startTime || !supplied.endDate || !supplied.endTime)
        throw Error("invalid_visits");
      const confirmed = supplied as Times;
      validateVisits([{ name, times: [confirmed] }]);
      return confirmed;
    });
    return { name, kind, times, code: optionalText(request.code), city: optionalText(request.city),
      district: optionalText(request.district) };
  }));
}

function nextDay(day: string) {
  const date = new Date(day + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

function interval(code: string, time: Times): Interval {
  const clock = (value: string) => value.slice(0, 2) + ":" + value.slice(2);
  return { institutionCode: code, startAt: time.startDate + "T" + clock(time.startTime),
    endAt: time.endDate + "T" + clock(time.endTime) };
}

export function parseSubmittedIntervals(input: unknown): Interval[] {
  const groups = parseRegistration(input);
  if (groups.length !== 1) throw Error("invalid_submitted_visits");
  return groups[0].flatMap(({ code, times }) => {
    if (!code) throw Error("invalid_submitted_visits");
    return times.map(time => {
      if ("shift" in time) throw Error("invalid_submitted_visits");
      return interval(code, time);
    });
  });
}

export function pendingRegistrationIds(store: CaseStore, groups: ConfirmedVisit[][]) {
  return store.findOpenRegistrations(groups.flatMap(visits =>
    visits.flatMap(visit => visit.times.map(time => interval(visit.code, time)))));
}

export async function resolveRegistration(groups: RequestedVisit[][], store: CaseStore,
  lookupCode: (visit: Visit) => Promise<string>, useSavedSettings = true): Promise<ConfirmedVisit[][]> {
  // Validate every group and resolve saved shifts before doing a platform lookup.
  const resolved = groups.map(group => group.map(request => {
    const { code, name } = request;
    checkKnownInstitution(store, request);
    const matches = useSavedSettings && !code ? store.findInstitutions(name) : [];
    if (matches.length > 1) throw Error("ambiguous_clinic_codes");
    const institution = code ? store.findInstitutionByCode(code) : matches[0];
    const knownCode = code ?? institution?.code;
    const times = request.times.map(time => {
      if (!("shift" in time)) return time;
      const [shift, ...others] = knownCode ? store.findInstitutionShifts(knownCode, time.shift) : [];
      if (!shift || others.length) throw Error("unknown_shift");
      const expected = { startDate: time.date, startTime: shift.startTime.replace(":", ""),
        endDate: shift.endTime < shift.startTime ? nextDay(time.date) : time.date,
        endTime: shift.endTime.replace(":", "") };
      if ((Object.keys(expected) as (keyof Times)[]).some(key => time[key] !== undefined && time[key] !== expected[key]))
        throw Error("shift_time_conflict");
      return expected;
    });
    const kind = institution?.category === "醫事機構" ? "medical" : institution?.category === "非醫事機構" ? "other" : undefined;
    const visit: Visit = { name: institution?.name ?? name, code: knownCode, city: request.city ?? institution?.city,
      district: request.district ?? institution?.district, kind: request.kind ?? kind, times };
    validateVisits([visit]);
    return visit;
  }));
  const output: ConfirmedVisit[][] = [];
  for (const group of resolved) {
    const byCode = new Map<string, ConfirmedVisit>();
    for (const visit of group) {
      const code = visit.code ?? await lookupCode(visit);
      if (!code.trim()) throw Error("missing_clinic_code");
      const kind = /^(?:9[AKNTY]|78|98|A[3-8])/.test(code) ? "other" : visit.kind;
      const saved = byCode.get(code);
      if (saved && (saved.name !== visit.name || saved.kind !== kind || saved.city !== visit.city || saved.district !== visit.district)) throw Error("invalid_visits");
      byCode.set(code, { ...visit, kind, code, times: [...(saved?.times ?? []), ...visit.times] });
    }
    output.push([...byCode.values()]);
  }
  return output;
}

export type RegistrationResult = {
  status: "all_duplicate" | "pending_verification" | "ready_for_review" | "submitted";
  duplicates: Interval[];
  overlaps: Interval[];
  unverified: Interval[];
  localId?: string;
};

interface RegistrationActions {
  search: SearchRegistrations;
  prepare: (visits: Visit[], localId: string) => Promise<string | null>;
  recover?: (localId: string) => Promise<"pending_verification" | "submitted">;
  review?: () => Promise<void>;
  report?: (result: RegistrationResult) => void;
  interrupted?: () => boolean;
  launchId?: string;
  requireAll?: boolean;
}

export async function runRegistration(store: CaseStore, groups: ConfirmedVisit[][], actions: RegistrationActions) {
  const results: RegistrationResult[] = [];
  for (const [groupIndex, visits] of groups.entries()) {
    if (actions.interrupted?.()) break;
    const seen = new Set<string>();
    const requests = visits.flatMap(visit => visit.times.flatMap(time => {
      const shift = interval(visit.code, time);
      const key = JSON.stringify(shift);
      if (seen.has(key)) return [];
      seen.add(key);
      return [{ visit, time, shift }];
    }));
    const intervals = requests.map(request => request.shift);
    const result: RegistrationResult = { status: "pending_verification", duplicates: [], overlaps: [], unverified: [] };
    results.push(result);
    const recover = async (existing: string[]) => {
      [result.localId] = existing;
      const statuses = [];
      for (const id of existing) statuses.push(await actions.recover?.(id));
      if (statuses.every(status => status === "submitted")) result.status = "submitted";
      actions.report?.(result);
    };
    const existing = store.findOpenRegistrations(intervals);
    if (existing.length) {
      await recover(existing);
      continue;
    }
    const checkedThrough = store.registrationRevision();
    const decisions = await checkShifts(intervals, actions.search);
    const clear = requests.filter(({ shift }, index) => {
      const decision = decisions[index];
      if (decision === "duplicate") result.duplicates.push(shift);
      if (decision === "overlap") result.overlaps.push(shift);
      if (decision === "pending_verification") result.unverified.push(shift);
      return decision === "clear";
    });
    if (!clear.length || (actions.requireAll && clear.length !== intervals.length)) {
      if (result.duplicates.length === intervals.length) result.status = "all_duplicate";
      actions.report?.(result);
      continue;
    }
    if (actions.interrupted?.()) break;
    const launch = actions.launchId ? { localId: actions.launchId, groupIndex } : undefined;
    const claim = store.claimRegistration(clear.map(request => request.shift), checkedThrough, launch);
    if (!claim.localId) {
      await recover(claim.existing);
      continue;
    }
    result.localId = claim.localId;
    const remaining = visits.flatMap(visit => {
      const times = clear.filter(request => request.visit === visit).map(request => request.time);
      return times.length ? [{ ...visit, times }] : [];
    });
    let numberBound: boolean;
    try {
      const caseNumber = await actions.prepare(remaining, claim.localId);
      numberBound = store.recordPreview(claim.localId, caseNumber);
      // The browser handoff is independent of the local identity check.
      result.status = "ready_for_review";
      actions.report?.({ ...result });
    } catch {
      store.mark(claim.localId, "pending_verification", true);
      if (!actions.launchId) result.status = await actions.recover?.(claim.localId) ?? "pending_verification";
      else result.status = "pending_verification";
      actions.report?.(result);
      continue;
    }
    if (!actions.review) continue;
    await actions.review().catch(() => {});
    store.mark(claim.localId, "pending_verification", true);
    result.status = actions.launchId || !numberBound ? "pending_verification"
      : await actions.recover?.(claim.localId) ?? "pending_verification";
    actions.report?.(result);
  }
  return results;
}
