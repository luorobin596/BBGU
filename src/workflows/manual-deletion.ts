import { z } from "zod";
import { validInterval } from "./original-registration.js";

const identifier = z.string().regex(/^[A-Za-z0-9-]{1,32}$/);
export const manualInput = z.strictObject({
  caseNumber: identifier, manualDeletionId: z.uuid(), confirmedManualDeletion: z.literal(true),
});
export const missingReply = z.strictObject({
  status: z.literal("manual_deletion_check"), source: z.literal("portal"), cases: z.tuple([]),
  draft: z.strictObject({
    localId: z.uuid(), caseNumber: identifier, revision: z.number().int().positive(), lastCheckedAt: z.string().nullable(),
    intervals: z.array(z.strictObject({
      institutionCode: identifier, startAt: z.string(), endAt: z.string(),
    }).refine(validInterval)).min(1),
  }),
});
