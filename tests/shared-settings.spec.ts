import { expect, test } from "@playwright/test";
import { DatabaseSync } from "node:sqlite";
import { CaseStore } from "../src/records/store";
import { runSettingsCommand } from "../src/cli/settings";
import { parseRegistration, resolveRegistration, runRegistration } from "../src/workflows/register";

type Reply = { status: string; requestId?: string; summary?: string; candidates?: any[];
  institution?: any; shift?: any; change?: any; locationId?: string; code?: string };

for (const kind of ["medical", "other"] as const) {
  test(kind + " saved locations, aliases and shifts stay independent across reopen", async ({}, info) => {
    const file = info.outputPath("settings.sqlite");
    let store = new CaseStore(file);
    const summaries: string[] = [];
    const call = async (command: string, input: unknown, accept = true): Promise<Reply> =>
      await runSettingsCommand(store, command, input, async summary => { summaries.push(summary); return accept; }) as Reply;
    const apply = async (proposal: Reply) => {
      expect(proposal.status).toBe("pending_approval");
      const applied = await call("apply", { requestId: proposal.requestId });
      expect(applied.status).toBe("applied");
      expect((await call("result", { requestId: proposal.requestId })).change).toEqual(applied.change);
      return applied;
    };
    const institution = (name: string) => ({ name, city: "臺北市", district: "中正區",
      category: kind === "medical" ? "醫事機構" : "非醫事機構" });
    const institutionCode = "DEMO-SAME";
    let a = "", b = "", caseId = "";
    try {
      const first = await apply(await call("propose-institution", { operation: "add", institutionCode,
        institution: institution("青禾東站"), aliases: ["東站", "共同站"] }));
      a = first.change.after.locationId;
      const second = await apply(await call("propose-institution", { operation: "add", institutionCode,
        institution: institution("青禾西站"), aliases: ["西站", "共同站"] }));
      b = second.change.after.locationId;
      expect(a).not.toBe(b);
      expect(summaries[1]).toContain("新增地點");
      expect(summaries[1]).toContain("青禾西站");
      const shift = (locationId: string, startTime: string, endTime: string, aliases: string[]) =>
        ({ locationId, institutionCode, name: "A 班", aliases, startTime, endTime });
      await apply(await call("propose-shift", shift(a, "08:00", "12:00", ["東早", "共用班"])));
      await apply(await call("propose-shift", shift(b, "09:00", "13:00", ["西早", "共用班"])));
      await apply(await call("propose-shift", { locationId: a, name: "B 班", aliases: ["共用班"],
        startTime: "14:00", endTime: "16:00" }));
      expect((await call("find-institution", { institutionCode })).status).toBe("ambiguous");
      expect((await call("find-institution", { name: "共同站" })).candidates).toHaveLength(2);
      for (const [key, value, id] of [["name", "青禾東站", a], ["name", "西站", b], ["locationId", a, a]]) {
        expect((await call("find-institution", { [key]: value })).institution.locationId).toBe(id);
      }
      expect((await call("find-shift", { institutionCode, name: "A 班" })).candidates).toHaveLength(2);
      expect((await call("find-shift", { locationId: a, name: "共用班" })).candidates).toHaveLength(2);
      expect((await call("find-shift", { locationId: b, name: "東早" })).status).toBe("not_found");
      expect((await call("propose-shift", { ...shift(a, "10:00", "12:00", []), institutionCode: "WRONG" })).status)
        .toBe("institution_unconfirmed");
      expect((await call("propose-institution", { institutionCode, aliases: [] })).status).toBe("institution_unconfirmed");
      expect(store.findInstitutionByCode(institutionCode)).toBeUndefined();
      const request = (name: string) => parseRegistration([{ name, code: institutionCode, times: [{ date: "2027-12-03", shift: "A 班" }] }]);
      await expect(resolveRegistration(request("共同站"), store, async () => "", true, true)).rejects.toThrow("ambiguous_location");
      await expect(resolveRegistration(parseRegistration([{ name: "東站", code: institutionCode,
        times: [{ date: "2027-12-03", shift: "共用班" }] }]), store, async () => "", true, true)).rejects.toThrow("unknown_shift");
      await expect(resolveRegistration(parseRegistration([{ name: "西站", code: institutionCode,
        times: [{ date: "2027-12-03", shift: "東早" }] }]), store, async () => "", true, true)).rejects.toThrow("unknown_shift");
      const groups = await resolveRegistration(parseRegistration(["東站", "西站"].map(name => ({ name, code: institutionCode,
        times: [{ date: "2027-12-03", shift: "A 班" }] }))), store, async () => "", true, true);
      expect(groups[0].map(v => [v.locationId, v.times[0].startTime, v.times[0].endTime]))
        .toEqual([[a, "0800", "1200"], [b, "0900", "1300"]]);
      // Store a historical case separately so the same-code overlap rule remains unchanged.
      const [result] = await runRegistration(store, [[groups[0][0]]], {
        search: async () => ({ complete: true, cases: [] }), prepare: async () => "DEMO-HISTORY",
      });
      caseId = result.localId!;
      const historical = store.read(caseId)!.prefill;
      const rename = await call("propose-institution", { locationId: a, aliases: ["東新站", "共同站"],
        institution: institution("青禾東新站") });
      await apply(rename);
      await apply(await call("propose-shift", shift(a, "08:30", "12:30", ["東早"] )));
      expect(store.read(caseId)!.prefill).toEqual(historical);
      expect((await call("find-shift", { locationId: b, name: "西早" })).shift).toMatchObject({ startTime: "09:00", endTime: "13:00" });
      expect((await call("find-institution", { locationId: a })).institution.name).toBe("青禾東新站");
      expect((await call("propose-institution", { locationId: a, aliases: [], institution: institution("青禾西站") })).status)
        .toBe("institution_unconfirmed");
    } finally { store.close(); }
    store = new CaseStore(file);
    try {
      expect(store.findSavedLocations({ code: institutionCode }).map(l => l.locationId).sort()).toEqual([a,b].sort());
      for (const [locationId, startTime, endTime] of [[a,"08:30","12:30"],[b,"09:00","13:00"]]) {
        expect((await call("find-shift", { locationId, name: "A 班" })).shift).toMatchObject({ startTime, endTime });
      }
      expect(store.read(caseId)!.prefill[0].location).toMatchObject({ locationId: a, name: "青禾東站" });
      const reopened = await resolveRegistration(parseRegistration([{ name: "西站", code: institutionCode,
        times: [{ date: "2027-12-04", shift: "A 班" }] }]), store, async () => "", true, true);
      expect(reopened[0][0].times[0]).toMatchObject({ startTime: "0900", endTime: "1300" });
    } finally { store.close(); }
  });
}

test("CLI rejects declined, expired and concurrently changed requests without writing", async ({}, info) => {
  const file = info.outputPath("settings.sqlite");
  const store = new CaseStore(file);
  const run = (command: string, input: unknown, accepted = true) => runSettingsCommand(store, command, input, async () => accepted) as Promise<Reply>;
  try {
    store.saveInstitution({ code: "DEMO", name: "測試站", city: "臺北市", district: "中正區", category: "醫事機構", aliases: [] });
    const locationId = store.findSavedLocations({ code: "DEMO" })[0].locationId;
    const input = { locationId, name: "A 班", aliases: [], startTime: "08:00", endTime: "12:00" };
    const declined = await run("propose-shift", input);
    expect(await run("apply", { requestId: declined.requestId }, false)).toMatchObject({ status: "not_applied", code: "declined" });
    expect(await run("apply", { requestId: declined.requestId })).toMatchObject({ code: "request_closed" });
    const expired = await run("propose-shift", input);
    const db = new DatabaseSync(file);
    try { db.function("bbgu_write_v2", () => 1); db.prepare("UPDATE setting_requests SET expiresAt=0 WHERE id=?").run(expired.requestId!); }
    finally { db.close(); }
    expect(await run("apply", { requestId: expired.requestId })).toMatchObject({ code: "request_closed" });
    const stale = await run("propose-shift", input);
    const winner = await run("propose-shift", { ...input, endTime: "13:00" });
    expect((await run("apply", { requestId: winner.requestId })).status).toBe("applied");
    expect(await run("apply", { requestId: stale.requestId })).toMatchObject({ status: "not_applied", code: "write_rejected" });
    expect(store.findLocationShifts(locationId)).toMatchObject([{ endTime: "13:00" }]);
  } finally { store.close(); }
});

test("MCP settings require approval and read back the selected location", async ({}, info) => {
  const { callSettings } = await import(new URL("../dist/mcp/tools/settings.js", import.meta.url).href);
  const file = info.outputPath("mcp-settings.sqlite");
  const messages: string[] = [];
  let accept = true;
  const server = { elicitInput: async (request: { message: string }) => {
    messages.push(request.message); return { action: accept ? "accept" : "decline", content: {} };
  } } as never;
  const call = async (name: string, args: unknown) => (await callSettings(server, { file },
    ("bbgu_settings_" + name) as never, args, 1, new AbortController().signal)).structuredContent as Reply;
  const add = async (name: string) => {
    const p = await call("propose_institution", { operation: "add", institutionCode: "DEMO", aliases: [name + "別名"],
      institution: { name, city: "臺北市", district: "中正區", category: "非醫事機構" } });
    expect(p.status).toBe("pending_approval");
    expect(await call("apply", { requestId: p.requestId })).toMatchObject({ status: "applied", change: { after: { name } } });
    expect((await call("get_result", { requestId: p.requestId })).status).toBe("applied");
    return p.change.after.locationId as string;
  };
  const a = await add("甲站"), b = await add("乙站");
  expect((await call("find_institution", { institutionCode: "DEMO" })).candidates).toHaveLength(2);
  const proposal = await call("propose_shift", { locationId: b, name: "A 班", aliases: ["早"], startTime: "09:00", endTime: "13:00" });
  accept = false;
  expect(await call("apply", { requestId: proposal.requestId })).toMatchObject({ status: "not_applied", code: "declined" });
  expect((await call("find_shift", { locationId: b, name: "A 班" })).status).toBe("not_found");
  accept = true;
  const next = await call("propose_shift", { locationId: b, name: "A 班", aliases: ["早"], startTime: "09:00", endTime: "13:00" });
  expect((await call("apply", { requestId: next.requestId })).status).toBe("applied");
  expect((await call("find_shift", { locationId: a, name: "早" })).status).toBe("not_found");
  expect((await call("find_shift", { locationId: b, name: "早" })).shift).toMatchObject({ startTime: "09:00", endTime: "13:00" });
  expect(messages[1]).toContain("新增地點");
  expect(messages.at(-1)).toContain("乙站");
  expect(messages.at(-1)).toContain("09:00–13:00");
  const rename = await call("propose_institution", { operation: "update", locationId: b, aliases: ["乙新別名"],
    institution: { name: "乙新站", city: "臺北市", district: "中正區", category: "非醫事機構" } });
  expect((await call("apply", { requestId: rename.requestId })).status).toBe("applied");
  expect(messages.at(-1)).toContain("修改地點");
  expect(messages.at(-1)).toContain("乙站");
  expect(messages.at(-1)).toContain("乙新站");
  expect((await call("find_institution", { locationId: b })).institution).toMatchObject({ name: "乙新站", aliases: ["乙新別名"] });
  const shift = await call("propose_shift", { locationId: b, name: "A 班", aliases: ["新早"], startTime: "10:00", endTime: "14:00" });
  expect((await call("apply", { requestId: shift.requestId })).status).toBe("applied");
  expect(messages.at(-1)).toContain("09:00–13:00");
  expect(messages.at(-1)).toContain("10:00–14:00");
  expect((await call("find_shift", { locationId: b, name: "新早" })).shift).toMatchObject({ startTime: "10:00", endTime: "14:00" });
  expect((await call("find_shift", { locationId: a, name: "新早" })).status).toBe("not_found");
  expect((await call("get_result", { requestId: shift.requestId })).status).toBe("applied");
});
