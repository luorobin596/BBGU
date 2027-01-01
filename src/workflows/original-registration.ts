import type { Interval } from "../records/store.js";
import { sameShift } from "./check-shifts.js";

export type OriginalSelection = {
  localId?: string;
  caseNumber?: string;
  dates?: { from: string; to: string };
  institutionCode?: string;
  locationId?: string;
};

export type OriginalRegistration = {
  localId: string;
  caseNumber: string;
  progress: string;
  intervals: Interval[];
};

export type FindOriginal = (selection: OriginalSelection) => Promise<readonly OriginalRegistration[]>;

function day(value: string) {
  const date = new Date(value);
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(+date) && date.toISOString().startsWith(value);
}

export function validInterval({ institutionCode, startAt, endAt }: Interval) {
  const time = (value: string) => /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/.test(value) && day(value.slice(0, 10));
  return !!institutionCode.trim() && time(startAt) && time(endAt) && startAt < endAt;
}

export function uniqueShifts(shifts: readonly Interval[]) {
  return shifts.every((shift, index) => shifts.findIndex(candidate => sameShift(candidate, shift)) === index);
}

export async function findOriginalRegistration(selection: OriginalSelection, find: FindOriginal) {
  const { localId, caseNumber, dates, institutionCode, locationId } = selection;
  if ((!localId?.trim() && !caseNumber?.trim() && !dates) ||
      (dates && (!day(dates.from) || !day(dates.to) || dates.from > dates.to))) {
    return { status: "needs_input" } as const;
  }
  const records = (await find(selection)).filter(record =>
    (!localId || localId === record.localId) && (!caseNumber || caseNumber === record.caseNumber) &&
    ((!dates && !institutionCode && !locationId) || record.intervals.some(shift =>
      (!institutionCode || shift.institutionCode === institutionCode) &&
      (!locationId || shift.location?.locationId === locationId) &&
      (!dates || (shift.startAt.slice(0, 10) <= dates.to && shift.endAt.slice(0, 10) >= dates.from)))),
  );
  const [original] = records;
  if (records.length === 1 && original.progress === "已核准") return { status: "approved_locked" } as const;
  if (records.length !== 1 || !original.caseNumber.trim() || !original.intervals.length ||
      !original.intervals.every(validInterval) || !uniqueShifts(original.intervals) ||
      !["未送審", "審核中"].includes(original.progress)) {
    return { status: "needs_confirmation" } as const;
  }
  return { status: "identified", original } as const;
}
