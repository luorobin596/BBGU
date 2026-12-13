import { z } from "zod";
import { validateListQuery } from "../browser/query.js";
import { launchInput } from "./register-launch-input.js";
import { parseSubmittedIntervals } from "./register.js";
import { uniqueShifts, validInterval } from "./original-registration.js";

const code = z.string().regex(/^[A-Za-z0-9-]{1,32}$/);
export const cancelInput = z.strictObject({
  localId: z.uuid().optional(), caseNumber: code.optional(),
  dates: z.strictObject({ from: z.iso.date(), to: z.iso.date() }).optional(),
  institutionCode: code.optional(), progress: z.enum(["未送審", "審核中"]).optional(),
});
const visit = launchInput.shape.groups.element.element.extend({ code });
export const changeInput = cancelInput.extend({
  changes: z.array(z.strictObject({
    original: z.strictObject({ institutionCode: code, startAt: z.string(), endAt: z.string() }),
    replacement: visit.extend({ times: visit.shape.times.length(1) }),
  })).min(1),
  institutions: z.array(z.strictObject({ code, name: z.string().trim().min(1).max(128) })).optional(),
});

export function parseRemoval(command: "cancel" | "change", value: unknown) {
  const input = command === "cancel" ? { ...cancelInput.parse(value), changes: undefined, institutions: undefined } : changeInput.parse(value);
  validateListQuery({ category: "register", progress: [input.progress ?? "審核中"], dates: input.dates,
    caseNumber: input.caseNumber ?? input.localId });
  if (input.changes) {
    const originals = input.changes.map(item => item.original);
    if (!originals.every(validInterval) || !uniqueShifts(originals)) throw Error("invalid_interval");
    const replacements = input.changes.map(item => parseSubmittedIntervals([item.replacement])[0]);
    if (!uniqueShifts(replacements)) throw Error("invalid_replacement");
  }
  return input;
}
