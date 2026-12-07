import { z } from "zod";
import { openSession, SessionInUseError } from "../../browser/session.js";
import { CaseStore } from "../../records/store.js";
import { checkRegistrationWithSessionInUse, runRegisterCommand } from "../../workflows/register-command.js";
import { parseRegistration, type RegistrationResult } from "../../workflows/register.js";

const text = z.string().trim().min(1);
const time = z.strictObject({
  startDate: text.optional(), startTime: text.optional(), endDate: text.optional(), endTime: text.optional(),
  date: text.optional(), shift: text.optional(),
});
const visit = z.strictObject({
  name: text, code: text.optional(), city: text.optional(), district: text.optional(),
  kind: z.enum(["medical", "other"]).optional(), times: z.array(time).min(1),
});
const input = z.strictObject({
  groups: z.array(z.array(visit).min(1)).min(1), mode: z.literal("持續").optional(),
});

export const registerTool = {
  name: "bbgu_register_prepare",
  description: "依已核對的機構與時段準備登錄，停在專用 Chrome 的人工預覽。",
  inputSchema: z.toJSONSchema(input, { target: "draft-07" }) as { type: "object" },
};
export function registrationInput(value: unknown) {
  return { input: parseRegistration(input.parse(value)) };
}

type GroupResult = Pick<RegistrationResult, "status" | "localId">;
export type RegisterReply = GroupResult & { groups?: GroupResult[] } |
  { status: "host_unverified" | "invalid_input" | "session_in_use" | "failed" };

type Session = Awaited<ReturnType<typeof openSession>>;
export function createRegistrationRunner(open: () => Promise<Session>, createStore: () => CaseStore) {
  const sessions = new Set<Session>();
  let stopping = false;
  return {
    async prepare(command: ReturnType<typeof registrationInput>): Promise<RegisterReply> {
      if (stopping) return { status: "failed" };
      let session: Session | undefined;
      let store: CaseStore;
      try {
        store = createStore();
      } catch {
        return { status: "failed" };
      }
      try {
        session = await open();
      } catch (error) {
        try {
          if (!(error instanceof SessionInUseError)) return { status: "failed" };
          const groups = await checkRegistrationWithSessionInUse(store, command);
          if (!groups.length) return { status: "session_in_use" };
          const results = groups.map(({ localId }): GroupResult => ({ status: "pending_verification", localId }));
          return { ...results[0], groups: results };
        } catch {
          return { status: "failed" };
        } finally {
          store.close();
        }
      }
      if (stopping) {
        try {
          await session.close();
        } finally {
          store.close();
        }
        return { status: "failed" };
      }

      const opened = session;
      sessions.add(opened);
      void opened.closed.then(() => sessions.delete(opened));
      return new Promise<RegisterReply>(resolve => {
        const groups: GroupResult[] = [];
        let handedOff = false;
        const publish = ({ status, localId }: RegistrationResult) => {
          const summary = localId ? { status, localId } : { status };
          groups.push(summary);
          if (!handedOff && status === "ready_for_review") {
            handedOff = true;
            resolve({ ...summary, groups: [...groups] });
          }
        };
        const finish = async () => {
          try {
            await runRegisterCommand(opened.context, store, command, () => {}, () => {}, publish);
            const result = groups.find(group => group.status === "pending_verification")
              ?? groups.find(group => group.status === "submitted") ?? groups[0];
            resolve(result ? { ...result, groups } : { status: "failed" });
          } catch {
            resolve({ status: "failed" });
          } finally {
            store.close();
            if (!handedOff) await opened.close();
          }
        };
        void finish().catch(() => resolve({ status: "failed" }));
      });
    },
    async close() {
      stopping = true;
      await Promise.allSettled([...sessions].map(session => session.close()));
    },
  };
}
