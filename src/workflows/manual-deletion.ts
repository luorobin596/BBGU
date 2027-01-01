import { z } from "zod";
import { validInterval } from "./original-registration.js";
import { locationSnapshot } from "../records/location-schema.js";

const identifier = z.string().regex(/^[A-Za-z0-9-]{1,32}$/);
import { progressScope, queryEvidence, localQueryHistory } from "./query-evidence.js";
export { progressScope };
export const coverage = z.strictObject({
  checkedProgress: z.array(z.enum(progressScope)), matchCount: z.number().int().nonnegative(), listComplete: z.boolean(),
});
export const manualInput = z.union([z.strictObject({
  caseNumber: identifier, manualDeletionId: z.uuid(), confirmedManualDeletion: z.literal(true),
}), z.strictObject({
  caseNumber: identifier, manualDeletionId: z.uuid(), confirmRecheck: z.literal(true),
})]);
export const missingReply = z.strictObject({
  status: z.literal("manual_deletion_check"), source: z.literal("portal"), cases: z.tuple([]),
  evidence: queryEvidence, localHistory: localQueryHistory,
  draft: z.strictObject({
    handoff: z.strictObject({ requestId: z.uuid(), operation: z.enum(["cancel", "change"]) }).optional(),
    localId: z.uuid(), caseNumber: identifier, revision: z.number().int().positive(), lastCheckedAt: z.string().nullable(),
    intervals: z.array(z.strictObject({
      institutionCode: identifier, startAt: z.string(), endAt: z.string(), location: locationSnapshot.optional(),
    }).refine(validInterval)).min(1),
  }),
});
