import { z } from "zod";
export const progressScope = ["未送審", "審核中", "已核准", "不核准", "退回", "註銷", "申請撤案"];

export const queryEvidence = z.strictObject({
  caseNumber: z.string(),
  caseOnly: z.boolean(),
  requestedProgress: z.array(z.enum(progressScope)),
  checkedProgress: z.array(z.enum(progressScope)),
  matchCount: z.number().int().nonnegative(),
  listComplete: z.boolean(),
  outcome: z.enum(["found", "not_found", "not_found_in_scope", "incomplete", "conflict"]),
});

export type Evidence = z.infer<typeof queryEvidence>;

export const localQueryHistory = z.strictObject({
  progress: z.string().nullable(),
  deletion: z.strictObject({
    source: z.enum(["verified_operation", "manual", "rechecked", "unknown"]),
    recordedAt: z.string().nullable(),
  }).optional(),
  operations: z.array(z.strictObject({ requestId: z.uuid(), operation: z.enum(["cancel", "change"]), status: z.string() })),
});
