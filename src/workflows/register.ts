import { validateVisits, type Visit } from "../browser/register.js";
import type { CaseStore, Interval } from "../records/store.js";
import { checkShifts, sameShift, type SearchRegistrations } from "./check-shifts.js";
import { checkKnownInstitution, resolveLocation, LocationResolutionError } from "./institution-resolution.js";
import { newLocation, sameLocationDetails, distinctLocationEvidence, type Location } from "../records/locations.js";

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
    const request = fields(value, ["name", "code", "locationId", "city", "district", "kind", "address", "optionKey", "distinctLocation", "times"]);
    const name = optionalText(request.name);
    const kind = optionalText(request.kind);
    if (!name || (kind !== undefined && kind !== "medical" && kind !== "other")) throw Error("invalid_visits");
    if (request.code !== undefined && !/^[A-Za-z0-9-]{1,32}$/.test(String(request.code).trim())) throw Error("invalid_visits");
    if (request.locationId !== undefined && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(request.locationId)))
      throw Error("invalid_visits");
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
    if (request.distinctLocation !== undefined && request.distinctLocation !== true) throw Error("invalid_visits");
    return { name, kind, times, code: optionalText(request.code), city: optionalText(request.city),
      district: optionalText(request.district), locationId: optionalText(request.locationId),
      address: optionalText(request.address), optionKey: optionalText(request.optionKey),
      ...(request.distinctLocation ? { distinctLocation: true } : {}) };
  }));
}

function nextDay(day: string) {
  const date = new Date(day + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

function interval(code: string, time: Times, visit?: Visit): Interval {
  const clock = (value: string) => value.slice(0, 2) + ":" + value.slice(2);
  return { institutionCode: code, startAt: time.startDate + "T" + clock(time.startTime),
    endAt: time.endDate + "T" + clock(time.endTime),
    ...(visit?.locationId && visit.city && visit.district && visit.kind ? { location: {
      locationId: visit.locationId, code, name: visit.name, city: visit.city, district: visit.district, kind: visit.kind,
      ...(visit.address ? { address: visit.address } : {}), ...(visit.optionKey ? { optionKey: visit.optionKey } : {}),
      source: "user" as const,
    } } : {}) };
}

export function confirmedVisitIntervals(visits: ConfirmedVisit[]): Interval[] {
  return visits.flatMap(visit => visit.times.map(time => interval(visit.code, time, visit)));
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

// The operator may have changed times in the preview. Match each confirmed location
// to the draft by its identity, never by code alone.
export async function resolveSubmittedIntervals(input: unknown, store: CaseStore, localId: string) {
  parseSubmittedIntervals(input);
  const draft = store.read(localId);
  if (!draft || draft.category !== "register") throw Error("unknown_registration");
  const groups = parseRegistration(input);
  const prior = draft.prefill.flatMap(i => i.location ? [i.location] : []);
  // Older drafts may contain only code and time. Keep that uncertainty on a
  // single-location reconciliation until complete location evidence is supplied.
  if (!prior.length && groups[0].every(visit => visit.code && !visit.locationId && !visit.city && !visit.district && !visit.kind &&
      !visit.address && !visit.optionKey && draft.prefill.some(i => i.institutionCode === visit.code) &&
      groups[0].every(other => other.code !== visit.code || other.name === visit.name))) return parseSubmittedIntervals(input);
  const visits = groups[0].map(visit => {
    if (visit.locationId) return visit;
    const matching = [...new Map(prior.filter(location => location.code === visit.code && location.name === visit.name &&
      (!visit.city || location.city === visit.city) && (!visit.district || location.district === visit.district) &&
      (!visit.kind || location.kind === visit.kind) && (!visit.address || location.address === visit.address) &&
      (!visit.optionKey || location.optionKey === visit.optionKey)).map(location => [location.locationId, location])).values()];
    if (matching.length > 1) throw new LocationResolutionError("ambiguous_location", matching);
    const [location] = matching;
    return location ? { ...visit, locationId: location.locationId, city: visit.city ?? location.city,
      district: visit.district ?? location.district, kind: visit.kind ?? location.kind,
      address: visit.address ?? location.address, optionKey: visit.optionKey ?? location.optionKey } : visit;
  });
  const resolved = await resolveRegistration([visits], store, async () => { throw Error("missing_clinic_code"); }, false, true);
  return confirmedVisitIntervals(resolved[0]);
}

export function pendingRegistrationIds(store: CaseStore, groups: ConfirmedVisit[][]) {
  return store.findOpenRegistrations(groups.flatMap(visits =>
    visits.flatMap(visit => visit.times.map(time => interval(visit.code, time)))));
}

function resolveTimes(request: RequestedVisit, known: Location | undefined, store: CaseStore, useSavedSettings: boolean): Times[] {
  return request.times.map(time => {
    if (!("shift" in time)) return time;
    const [shift, ...others] = known && useSavedSettings ? store.findLocationShifts(known.locationId, time.shift) : [];
    if (!shift || others.length) throw Error("unknown_shift");
    const expected = { startDate: time.date, startTime: shift.startTime.replace(":", ""),
      endDate: shift.endTime < shift.startTime ? nextDay(time.date) : time.date,
      endTime: shift.endTime.replace(":", "") };
    if ((Object.keys(expected) as (keyof Times)[]).some(key => time[key] !== undefined && time[key] !== expected[key]))
      throw Error("shift_time_conflict");
    return expected;
  });
}

export function registrationDetails(groups: RequestedVisit[][], store: CaseStore, useSavedSettings = true) {
  return groups.map(group => group.map(request => {
    checkKnownInstitution(store, request);
    const known = resolveLocation(store, request);
    const details = { ...request, name: known?.name ?? request.name, code: known?.code ?? request.code,
      locationId: known?.locationId ?? request.locationId, city: request.city ?? known?.city,
      district: request.district ?? known?.district, kind: request.kind ?? known?.kind,
      address: request.address ?? known?.address, optionKey: request.optionKey ?? known?.optionKey,
      times: resolveTimes(request, known, store, useSavedSettings) };
    if (!details.city || !details.district || !details.kind) throw Error("incomplete_institution");
    return details;
  }));
}

export async function resolveRegistration(groups: RequestedVisit[][], store: CaseStore,
  lookupCode: (visit: Visit) => Promise<string>, useSavedSettings = true, requireComplete = false): Promise<ConfirmedVisit[][]> {
  if (requireComplete) registrationDetails(groups, store, useSavedSettings);
  // Resolve the location before looking up any shift or opening the platform.
  const resolved = groups.map(group => group.map(request => {
    checkKnownInstitution(store, request);
    const known = resolveLocation(store, request);
    const visit: Visit = { name: known?.name ?? request.name, code: known?.code ?? request.code,
      city: request.city ?? known?.city, district: request.district ?? known?.district,
      kind: request.kind ?? known?.kind, address: request.address ?? known?.address,
      optionKey: request.optionKey ?? known?.optionKey, locationId: known?.locationId ?? request.locationId,
      ...(request.distinctLocation ? { distinctLocation: true } : {}), times: [] };
    if (requireComplete && (!visit.city || !visit.district || !visit.kind)) throw Error("incomplete_institution");
    visit.times = resolveTimes(request, known, store, useSavedSettings);
    validateVisits([visit]);
    return visit;
  }));
  const output: ConfirmedVisit[][] = [];
  const identities: Location[] = [];
  for (const group of resolved) {
    const byLocation = new Map<string, ConfirmedVisit>();
    for (const visit of group) {
      const code = visit.code ?? await lookupCode(visit);
      if (!code.trim()) throw Error("missing_clinic_code");
      checkKnownInstitution(store, { ...visit, code });
      const matched = resolveLocation(store, { ...visit, code });
      let locationId = visit.locationId;
      if (matched) locationId = matched.locationId;
      if (visit.city && visit.district && visit.kind) {
        const details = { code, name: visit.name, city: visit.city, district: visit.district, kind: visit.kind,
          ...(visit.address ? { address: visit.address } : {}), ...(visit.optionKey ? { optionKey: visit.optionKey } : {}) };
        const exact = identities.filter(l => sameLocationDetails(l, details));
        if (exact.length > 1 || (locationId && exact.some(l => l.locationId !== locationId))) throw Error("ambiguous_location");
        if (!locationId && !exact.length && identities.some(l => l.code === code &&
            (!distinctLocationEvidence(l, details) || (l.name === details.name && !visit.distinctLocation && !details.optionKey))))
          throw Error("institution_conflict");
        const location = exact[0] ?? (locationId ? { ...details, locationId } : newLocation(details));
        locationId = location.locationId;
        if (!exact.length) identities.push(location);
      }
      const key = locationId ?? JSON.stringify([code, visit.name, visit.city, visit.district, visit.kind]);
      const saved = byLocation.get(key);
      byLocation.set(key, { ...visit, ...(locationId ? { locationId } : {}), code, times: [...(saved?.times ?? []), ...visit.times] });
    }
    output.push([...byLocation.values()]);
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
  preserved?: readonly Interval[];
}

export async function runRegistration(store: CaseStore, groups: ConfirmedVisit[][], actions: RegistrationActions) {
  const results: RegistrationResult[] = [];
  for (const [groupIndex, visits] of groups.entries()) {
    if (actions.interrupted?.()) break;
    const seen = new Set<string>();
    const requests = visits.flatMap(visit => visit.times.flatMap(time => {
      const shift = interval(visit.code, time, visit);
      const prior = actions.preserved?.find(i => sameShift(i, shift) && i.location &&
        i.location.locationId === shift.location?.locationId);
      if (prior?.location && shift.location && sameLocationDetails(prior.location, shift.location))
        shift.location = prior.location;
      const key = JSON.stringify([shift.institutionCode, shift.startAt, shift.endAt, shift.location?.locationId]);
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
    const internalOverlap = (shift: Interval, index: number) => intervals.some((other, otherIndex) =>
      index !== otherIndex && shift.institutionCode === other.institutionCode &&
      shift.startAt < other.endAt && other.startAt < shift.endAt);
    const clear = requests.filter(({ shift }, index) => {
      const decision = decisions[index];
      if (internalOverlap(shift, index)) { result.overlaps.push(shift); return false; }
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
