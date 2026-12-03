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
      prepare: async visits => { prepared.push(visits); },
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
      prepare: async visits => { prepared.push(visits); },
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
