import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { validateQueryRequest } from "../workflows/query-command.js";
import { launchGrantInput, parseLaunchInput } from "../workflows/register-launch-input.js";
import { parseRegistration } from "../workflows/register.js";
import { cancelInput, changeInput, parseRemoval } from "../workflows/removal-input.js";

export const version = "bbgu-session-2";
const field = z.string().trim().min(1).max(128);
const query = z.strictObject({
  category: z.enum(["register", "change", "cancel"]), progress: z.array(field).min(1).max(7).optional(),
  startTime: field.optional(), endTime: field.optional(), forCancellation: z.boolean().optional(),
  localId: z.uuid().optional(), caseNumber: field.optional(), forceRefresh: z.boolean().optional(), localOnly: z.boolean().optional(),
  dates: z.strictObject({ from: z.iso.date(), to: z.iso.date() }).optional(),
  institutionCode: field.optional(), institutionName: field.optional(), locationId: z.uuid().optional(),
  practitionerId: field.optional(), practitionerName: field.optional(),
  intent: z.enum(["status", "discover", "adopt"]).optional(),
  adoptIntervals: z.array(z.strictObject({ institutionCode: field, startAt: field, endAt: field })).min(1).max(100).optional(),
});
const operation = z.discriminatedUnion("command", [
  z.strictObject({ command: z.literal("status"), input: z.strictObject({}) }),
  z.strictObject({ command: z.literal("case-query"), input: query }),
  z.strictObject({ command: z.literal("register"), input: launchGrantInput }),
  z.strictObject({ command: z.literal("cli-register"), input: z.unknown() }),
  z.strictObject({ command: z.literal("cancel"), input: cancelInput }),
  z.strictObject({ command: z.literal("change"), input: changeInput }),
]);
const envelope = z.strictObject({
  version: z.literal(version), id: z.uuid(), expires: z.number().int(), operation,
});
export type Request = z.infer<typeof envelope>;
export type Reply = { status: string; [key: string]: unknown };
export type Handler = (message: Request, publish: (reply: Reply) => void) => Promise<Reply>;

export function request(command: Request["operation"]["command"], input: unknown, id: string = randomUUID()) {
  return validate({ version, id, expires: Date.now() + 60_000, operation: { command, input } });
}

export function validate(value: unknown) {
  const message = envelope.parse(value);
  const { command, input } = message.operation;
  const now = Date.now();
  if (message.expires <= now || message.expires > now + 60_000) throw Error("expired");
  switch (command) {
    case "status": break;
    case "case-query": validateQueryRequest(input); break;
    case "cli-register": parseRegistration(input); break;
    case "register": {
      const parsed = parseLaunchInput(JSON.parse(input.input));
      if (message.id !== input.localId || parsed.localId || parsed.snapshot !== input.input) throw Error("request_mismatch");
      break;
    }
    default: parseRemoval(command, input);
  }
  return message;
}

// One synchronous reservation spans the entire operation, including any human handoff.
export class Operations {
  private readonly seen = new Map<string, { hash: string; expires: number }>();
  private running = false;
  constructor(private readonly run: Handler) {}
  get busy() { return this.running; }

  async dispatch(value: unknown, respond: (reply: Reply) => void) {
    let message: Request;
    try { message = validate(value); } catch { respond({ status: "invalid_request" }); return; }
    const hash = createHash("sha256").update(JSON.stringify(message.operation)).digest("hex");
    const previous = this.seen.get(message.id);
    if (previous) {
      respond({ status: previous.hash === hash ? "already_received" : "request_mismatch" });
      return;
    }
    if (this.running) { respond({ status: "session_busy" }); return; }
    for (const [id, entry] of this.seen) if (entry.expires <= Date.now()) this.seen.delete(id);
    this.seen.set(message.id, { hash, expires: message.expires });
    this.running = true;
    let sent = false;
    const publish = (reply: Reply) => {
      if (!sent) { sent = true; respond(reply); }
    };
    try { publish(await this.run(message, publish)); }
    catch { publish({ status: "needs_verification" }); }
    finally { this.running = false; }
  }
}
