import { z } from "zod";
import { openSession, SessionInUseError } from "../../browser/session.js";
import { createPortalNavigator } from "../../browser/portal.js";
import { lookupRegisterCode } from "../../browser/register.js";
import { CaseStore } from "../../records/store.js";
import { checkRegistrationWithSessionInUse, runRegisterCommand } from "../../workflows/register-command.js";
import { parseRegistration, registrationDetails, type RegistrationResult } from "../../workflows/register.js";
import { LocationResolutionError } from "../../workflows/institution-resolution.js";

const text = z.string().trim().min(1);
const time = z.strictObject({
  startDate: text.optional(), startTime: text.optional(), endDate: text.optional(), endTime: text.optional(),
  date: text.optional(), shift: text.optional(),
});
const visit = z.strictObject({
  name: text, code: text.optional(), city: text.optional(), district: text.optional(),
  locationId: z.uuid().optional(), address: text.optional(), optionKey: text.optional(), distinctLocation: z.literal(true).optional(),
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

export const institutionLookupInput = z.strictObject({
  name: text.max(128), city: text.max(32), district: text.max(32), kind: z.enum(["medical", "other"]),
  address: text.max(128).optional(), optionKey: text.max(128).optional(), keyword: text.min(2).max(128),
}).refine(({ name, keyword }) => name.includes(keyword));
export const institutionLookupTool = {
  name: "bbgu_register_lookup_institution",
  description: "在專用 Chrome 以已核對全名、地區、類別與名稱關鍵字查出唯一機構代碼。",
  inputSchema: z.toJSONSchema(institutionLookupInput, { target: "draft-07" }) as { type: "object" },
};
export function registrationInput(value: unknown) {
  return { input: parseRegistration(input.parse(value)) };
}

type GroupResult = Pick<RegistrationResult, "status" | "localId">;
export type RegisterReply = GroupResult & { groups?: GroupResult[] } |
  { status: "host_unverified" | "invalid_input" | "session_in_use" | "failed" | "needs_institution_confirmation";
    candidates?: import("../../records/locations.js").Location[] };

type Session = Awaited<ReturnType<typeof openSession>>;
export function createRegistrationRunner(open: () => Promise<Session>, createStore: () => CaseStore) {
  const sessions = new Set<Session>();
  let stopping = false;
  let lookingUp = false;
  let lookupSession: Session | undefined;

  function track(session: Session) {
    sessions.add(session);
    void session.closed.then(() => {
      sessions.delete(session);
      if (lookupSession === session) lookupSession = undefined;
    });
  }

  return {
    async lookup({ keyword, ...institution }: z.infer<typeof institutionLookupInput>) {
      if (stopping) return { status: "failed" };
      if (lookingUp) return { status: "session_in_use" };
      lookingUp = true;
      try {
        if (!lookupSession) {
          const opened = await open();
          if (stopping) {
            await opened.close();
            return { status: "failed" };
          }
          lookupSession = opened;
          track(opened);
        }
        const page = lookupSession.context.pages()[0];
        page.setDefaultTimeout(15_000);
        await createPortalNavigator()(page, "register");
        const code = await lookupRegisterCode(page, institution, () => {}, keyword);
        if (!/^[A-Za-z0-9-]{1,32}$/.test(code)) return { status: "needs_institution_confirmation" };
        return { status: "ok", code };
      } catch (error) {
        if (error instanceof SessionInUseError) return { status: "session_in_use" };
        return { status: "needs_institution_confirmation" };
      } finally {
        lookingUp = false;
      }
    },
    async prepare(command: ReturnType<typeof registrationInput>): Promise<RegisterReply> {
      if (stopping) return { status: "failed" };
      if (lookingUp) return { status: "session_in_use" };
      let session: Session | undefined;
      let store: CaseStore;
      try {
        store = createStore();
      } catch {
        return { status: "failed" };
      }
      try {
        if ("input" in command) registrationDetails(command.input, store);
      } catch (error) {
        store.close();
        return { status: "needs_institution_confirmation", ...(error instanceof LocationResolutionError ? { candidates: error.candidates } : {}) };
      }
      try {
        session = lookupSession;
        lookupSession = undefined;
        if (!session) {
          session = await open();
          track(session);
        }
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
