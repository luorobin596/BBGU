import { z } from "zod";
import { validInterval } from "./original-registration.js";

const identifier = z.string().regex(/^[A-Za-z0-9-]{1,32}$/);
export const progressScope = ["未送審", "審核中", "已核准", "不核准", "退回", "註銷", "申請撤案"];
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
  draft: z.strictObject({
    handoff: z.strictObject({ requestId: z.uuid(), operation: z.enum(["cancel", "change"]) }).optional(),
    localId: z.uuid(), caseNumber: identifier, revision: z.number().int().positive(), lastCheckedAt: z.string().nullable(),
    intervals: z.array(z.strictObject({
      institutionCode: identifier, startAt: z.string(), endAt: z.string(),
    }).refine(validInterval)).min(1),
  }),
});
