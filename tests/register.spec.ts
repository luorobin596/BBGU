import { expect, test } from "@playwright/test";
import { CaseStore } from "../src/records/store";
import { parseRegistration, resolveRegistration, runRegistration } from "../src/workflows/register";
import { existingCases, shifts, visit } from "./register-fixture";

test("prepares only clear shifts, retaining two institutions in one application", async ({}, info) => {
  const store = new CaseStore(info.outputPath("cases.sqlite"));
  try {
    const groups = await resolveRegistration(parseRegistration([visit("A", shifts.filter(s => s.institutionCode === "A")),
      visit("B", [shifts[3]])]), store, async () => { throw Error("unexpected lookup"); });
    const prepared: unknown[] = [];
    const [result] = await runRegistration(store, groups, {
      search: async () => ({ complete: true, cases: existingCases }),
      prepare: async visits => { prepared.push(visits); return "DEMO-" + prepared.length; },
    });
    expect(result).toMatchObject({ status: "ready_for_review", duplicates: [shifts[0], shifts[4]], overlaps: [shifts[1]] });
    expect(prepared).toEqual([[visit("A", [shifts[2]]), visit("B", [shifts[3]])]]);
    expect(store.read(result.localId!)?.prefill).toEqual([shifts[2], shifts[3]]);
  } finally { store.close(); }
});

test("keeps independent groups separate and never prepares an all-duplicate group", async ({}, info) => {
  const store = new CaseStore(info.outputPath("cases.sqlite"));
  try {
    const groups = await resolveRegistration(parseRegistration({ groups: [
      [visit("A", [shifts[0], shifts[4]])], [visit("A", [shifts[2]])], [visit("B", [shifts[3]])],
    ] }), store, async () => "A");
    const prepared: unknown[] = [];
    const results = await runRegistration(store, groups, {
      search: async () => ({ complete: true, cases: existingCases }),
      prepare: async visits => { prepared.push(visits); return "DEMO-" + prepared.length; },
    });
    expect(results.map(result => result.status)).toEqual(["all_duplicate", "ready_for_review", "ready_for_review"]);
    expect(results[0].localId).toBeUndefined();
    expect(prepared).toEqual([[visit("A", [shifts[2]])], [visit("B", [shifts[3]])]]);
  } finally { store.close(); }
});

test("uses a confirmed institution and its named shift; rejects a conflicting explicit time", async ({}, info) => {
  const store = new CaseStore(info.outputPath("cases.sqlite"));
  try {
    store.saveInstitution({ code: "A", name: "甲機構", aliases: ["甲"], city: "臺北市", district: "中正區", category: "醫事機構" });
    store.saveInstitutionShift("A", { name: "早班", aliases: ["早"], startTime: "09:00", endTime: "12:00" });
    const lookup = async () => { throw Error("unexpected lookup"); };
    const input = [{ name: "甲", times: [{ date: "2026-12-05", shift: "早" }] }];
    const [group] = await resolveRegistration(parseRegistration(input), store, lookup);
    expect(group[0]).toMatchObject(visit("A", [shifts[2]]));
    await expect(resolveRegistration(parseRegistration([{
      name: "甲", times: [{ ...input[0].times[0], startTime: "0930" }],
    }]), store, lookup)).rejects.toThrow("shift_time_conflict");
  } finally { store.close(); }
});

test("rejects missing and invalid fields, unsupported modes, recurrence and attachments", () => {
  for (const mode of ["間斷", "選擇"]) {
    expect(() => parseRegistration({ mode, groups: [[visit("A", [shifts[2]])]] })).toThrow("unsupported_register_mode");
  }
  expect(() => parseRegistration({ groups: [[visit("A", [shifts[2]])]], attachment: "/missing/file" })).toThrow("unsupported_attachment");
  expect(() => parseRegistration([{ name: "甲機構", times: [{ recurrence: "weekly" }] }])).toThrow("unsupported_register_mode");
  expect(() => parseRegistration([{ name: "甲機構", times: [{ ...visit("A", [shifts[2]]).times[0], endTime: "0800" }] }])).toThrow("invalid_interval");
  expect(() => parseRegistration([{ code: "A", times: visit("A", [shifts[2]]).times }])).toThrow("invalid_visits");
});

test("preview numbers stay with the original group across handoff and independent reports", async ({}, info) => {
  const store = new CaseStore(info.outputPath("cases.sqlite"));
  try {
    const grant = store.registerLaunches.begin("launch", "demo", Date.now() + 60000)!;
    store.registerLaunches.accept(grant);
    const groups = await resolveRegistration(parseRegistration({ groups: [
      [visit("A", [shifts[2]])], [visit("B", [shifts[3]])],
    ] }), store, async () => "A");
    const ids: string[] = [];
    const snapshots: unknown[] = [];
    await runRegistration(store, groups, {
      launchId: "launch", search: async () => ({ complete: true, cases: [] }),
      prepare: async (_, id) => { ids.push(id); return "  PRE-" + ids.length + "  "; },
      review: async () => {
        snapshots.push(store.findByNumber("PRE-" + ids.length));
      },
    });
    expect(ids).toHaveLength(2);
    expect(snapshots).toMatchObject(ids.map(localId => ({
      localId, state: "ready_for_review", progress: null, submittedDate: null,
    })));
    expect(store.reportRegistration("launch", 2, "審核中").status).toBe("recorded");
    expect(store.reportRegistration("launch", 1, "未送審").status).toBe("recorded");
    for (const [i, localId] of ids.entries()) {
      expect(store.matchingRegistrations({ caseNumber: "PRE-" + (i + 1) })).toMatchObject([
        { localId, progress: i ? "審核中" : "未送審", submittedDate: null },
      ]);
      expect(store.findOpenRegistrations([shifts[i + 2]])).toEqual([localId]);
    }
    store.recordRemoval(ids[1], "PRE-2", "審核中");
    expect(store.findOpenRegistrations([shifts[3]])).toEqual([]);
    expect(store.reportRegistration("launch", 2, "審核中").status).toBe("needs_verification");
  } finally { store.close(); }
});

test("empty or conflicting preview numbers preserve ownership and permit manual reporting", async ({}, info) => {
  const store = new CaseStore(info.outputPath("cases.sqlite"));
  try {
    const owner = store.prepare("register", [shifts[0]]);
    store.recordPreview(owner, "TAKEN");
    for (const value of [null, "  ", "TAKEN"]) {
      const id = store.prepare("register", [shifts[1]]);
      store.recordPreview(id, value);
      expect(store.read(id)).toMatchObject({ state: "pending_verification", caseNumber: null });
      expect(store.reportPreview(id, "未送審").status).toBe("recorded");
      expect(store.findByNumber("TAKEN")?.localId).toBe(owner);
    }
    const groups = await resolveRegistration(parseRegistration([visit("A", [shifts[2]])]), store, async () => "A");
    const [result] = await runRegistration(store, groups, {
      search: async () => ({ complete: true, cases: [] }),
      prepare: async () => { throw Error("preview_not_reached"); },
    });
    expect(store.read(result.localId!)).toMatchObject({ caseNumber: null, state: "pending_verification" });
    expect(store.reportPreview(result.localId!, "未送審").status).toBe("needs_verification");
  } finally { store.close(); }
});
