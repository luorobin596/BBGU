import { z } from "zod";

const text = z.string().trim().min(1).max(128).regex(/^[^\p{Cc}\p{Cf}]+$/u);
export const locationFields = z.strictObject({
  name: text, city: text, district: text, kind: z.enum(["medical", "other"]),
  address: text.optional(), optionKey: text.optional(), locationId: z.uuid().optional(),
  distinctLocation: z.literal(true).optional(),
});
export const locationSnapshot = locationFields.omit({ distinctLocation: true }).extend({
  locationId: z.uuid(), code: text, source: z.enum(["user", "platform", "legacy"]),
});
