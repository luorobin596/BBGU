import { ErrorCode, McpError } from "@modelcontextprotocol/sdk/types.js";
import { expect, test } from "@playwright/test";
import { CaseStore } from "../src/records/store";
import { callRemoval } from "../src/mcp/tools/removal";
import { shifts } from "./register-fixture";

test("selection projects only local fields and rechecks both operations before approval", async ({}, info) => {
  const file = info.outputPath("db");
  const store = new CaseStore(file);
  const dates = { from: "2026-12-03", to: "2026-12-03" };
  const filter = { dates, institutionCode: "A" };
  let approvals = 0;
  const server = { elicitInput: async () => { approvals++; return { action: "decline" }; } };
  const call = async (name: string, input: object) => (await callRemoval(server as never, true, name, input, 1,
    new AbortController().signal, () => new CaseStore(file))).structuredContent!;
  const lookup = (input: object) => call("bbgu_removal_lookup", input);
  try {
    const id = store.syncDraft({ category: "register", caseNumber: "DEMO-1" }, [shifts[0]]);
    const locked = store.syncSubmitted({ category: "register", caseNumber: "DEMO-2", progress: "已核准",
      submittedDate: "2026-12-01", actual: [shifts[0]] });
    const unknown = store.prepare("register", [shifts[0]]);
    store.recordPreview(unknown, "DEMO-3");
    const result = await lookup(filter);
    expect(result.status).toBe("needs_confirmation");
    const candidates = result.candidates as Array<Record<string,unknown>>;
    expect(candidates).toHaveLength(3);
    for (const c of candidates) {
      expect(Object.keys(c).sort()).toEqual(["caseNumber","intervals","localId","progress"]);
      expect(c.intervals).toEqual([{ ...shifts[0], institutionName: null }]);
    }
    expect(await lookup({ ...filter, localId: id })).toEqual({ status: "located", localId: id, progress: "未送審" });
    expect(await lookup({ ...filter, localId: locked })).toMatchObject({ status: "approved_locked" });
    expect(await lookup({ ...filter, localId: unknown })).toEqual({ status: "needs_confirmation" });
    expect(await lookup({ ...filter, localId: id, caseNumber: "DEMO-2" })).toEqual({ status: "not_found" });
    expect(await lookup({ ...filter, forceRefresh: true })).toEqual({ status: "invalid_input" });
    expect(approvals).toBe(0);
    for (const tool of ["bbgu_change","bbgu_cancel"]) {
      const extra = tool === "bbgu_change" ? { changes: [{ original: shifts[0], replacement: {
        name: "測試", code: "A", times: [{ startDate: dates.from, endDate: dates.to, startTime: "1300", endTime: "1500" }] } }] } : {};
      const apply = (localId: string, progress = "未送審") => call(tool, { ...filter, localId, progress, ...extra });
      expect(await apply(locked)).toEqual({ status: "approved_locked" });
      expect(await apply(unknown)).toEqual({ status: "needs_confirmation" });
      expect(await apply(id, "審核中")).toEqual({ status: "needs_confirmation" });
      expect(await apply(id)).toEqual({ status: "not_applied" });
    }
    expect(approvals).toBe(2);
    let attempts = 0;
    const timeout = { elicitInput: async () => { attempts++; throw new McpError(ErrorCode.RequestTimeout, "timeout"); } };
    const resultTimeout = await callRemoval(timeout as never, true, "bbgu_cancel", { localId: id, progress: "未送審" },
      2, new AbortController().signal, () => new CaseStore(file));
    expect(resultTimeout.structuredContent).toEqual({ status: "confirmation_timeout" });
    expect(attempts).toBe(1);
    store.recordRemoval(id, "DEMO-1", "未送審");
    expect(await lookup({ ...filter, localId: id })).toEqual({ status: "not_found" });
    expect(await call("bbgu_cancel", { localId: id, progress: "未送審" })).toEqual({ status: "needs_confirmation" });
    expect(approvals).toBe(2);
  } finally { store.close(); }
});
