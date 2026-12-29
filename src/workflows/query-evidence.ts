import { z } from "zod";
import { progressScope } from "./manual-deletion.js";

export const queryEvidence = z.strictObject({
  caseNumber: z.string(),
  caseOnly: z.boolean(),
  requestedProgress: z.array(z.enum(progressScope)),
  checkedProgress: z.array(z.enum(progressScope)),
  matchCount: z.number().int().nonnegative(),
  listComplete: z.boolean(),
  outcome: z.enum(["found", "not_found", "not_found_in_scope", "incomplete", "conflict"]),
});

export const localQueryHistory = z.strictObject({
  progress: z.string().nullable(),
  operations: z.array(z.strictObject({ requestId: z.uuid(), operation: z.enum(["cancel", "change"]), status: z.string() })),
});
