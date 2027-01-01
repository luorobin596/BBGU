import { z } from "zod";
import { parseRegistration } from "./register.js";

const text = z.string().trim().min(1).max(128).regex(/^[^\p{Cc}\p{Cf}]+$/u);
const interval = z.strictObject({ startDate: text, startTime: text, endDate: text, endTime: text });
const visit = z.strictObject({
  name: text, code: z.string().trim().regex(/^[A-Za-z0-9-]{1,32}$/).optional(),
  locationId: z.uuid().optional(), address: text.optional(), optionKey: text.optional(), distinctLocation: z.literal(true).optional(),
  city: text.optional(), district: text.optional(), kind: z.enum(["medical", "other"]).optional(),
  times: z.array(interval).min(1),
});
const groups = z.array(z.array(visit).min(1)).min(1);
const batch = z.strictObject({ groups, mode: z.literal("持續").optional() });
export const maxLaunchInputBytes = 64 * 1024;
export const launchInput = batch.extend({ localId: z.uuid().optional() });
export const launchReceiptInput = z.strictObject({ localId: z.uuid() });
export const launchGrantInput = launchReceiptInput.extend({
  nonce: z.string().regex(/^[0-9a-f]{64}$/), input: z.string().max(maxLaunchInputBytes),
});

export function parseLaunchInput(value: unknown) {
  const { localId, ...input } = launchInput.parse(value);
  parseRegistration(input);
  const snapshot = JSON.stringify({ groups: input.groups, mode: "持續" });
  if (Buffer.byteLength(snapshot) > maxLaunchInputBytes) throw Error("invalid_launch_input");
  return { localId, snapshot, groups: input.groups };
}
