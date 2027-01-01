import { z } from "zod";
import { validateListQuery } from "../browser/query.js";
import { launchInput } from "./register-launch-input.js";
import { parseSubmittedIntervals } from "./register.js";
import { uniqueShifts, validInterval } from "./original-registration.js";

const code = z.string().regex(/^[A-Za-z0-9-]{1,32}$/);
export const cancelInput = z.strictObject({
  localId: z.uuid().optional(), caseNumber: code.optional(),
  dates: z.strictObject({ from: z.iso.date(), to: z.iso.date() }).optional(),
  institutionCode: code.optional(), locationId: z.uuid().optional(), progress: z.enum(["未送審", "審核中"]).optional(),
});
const visit = launchInput.shape.groups.element.element.extend({ code });
const originalInterval = z.strictObject({ institutionCode: code, startAt: z.string(), endAt: z.string() });
export const changeInput = cancelInput.extend({
  changes: z.array(z.strictObject({
    original: originalInterval,
    replacement: visit.extend({ times: visit.shape.times.length(1) }),
  })).min(1),
  institutions: z.array(visit.omit({ times: true })).optional(),
  originalLocations: z.array(z.strictObject({ interval: originalInterval, location: visit.omit({ times: true }) })).optional(),
});

export function parseRemoval(command: "cancel" | "change", value: unknown) {
  const input = command === "cancel" ? { ...cancelInput.parse(value), changes: undefined, institutions: undefined,
    originalLocations: undefined } : changeInput.parse(value);
  validateListQuery({ category: "register", progress: [input.progress ?? "審核中"], dates: input.dates,
    caseNumber: input.caseNumber ?? input.localId });
  if (input.changes) {
    const originals = input.changes.map(item => item.original);
    if (!originals.every(validInterval) || !uniqueShifts(originals)) throw Error("invalid_interval");
    const replacements = input.changes.map(item => parseSubmittedIntervals([item.replacement])[0]);
    if (!uniqueShifts(replacements)) throw Error("invalid_replacement");
    const mappings = input.originalLocations ?? [];
    if (mappings.length && (!mappings.every(m => validInterval(m.interval) &&
        m.interval.institutionCode === m.location.code) || !uniqueShifts(mappings.map(m => m.interval))))
      throw Error("invalid_interval");
  }
  return input;
}
