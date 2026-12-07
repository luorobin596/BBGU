import { expect, test } from "@playwright/test";
import { prepareCancellation, verifyCancellation } from "../src/workflows/cancel";
import { prepareChange } from "../src/workflows/change";
import type { OriginalRegistration } from "../src/workflows/original-registration";
import type { Interval } from "../src/records/store";

const shifts = [1, 2, 3, 4, 5].map(day => ({
  institutionCode: "DEMO", startAt: `2027-01-0${day}T09:00`, endAt: `2027-01-0${day}T12:00`,
}));
const approved: OriginalRegistration = {
  localId: "demo-local", caseNumber: "DEMO-001", progress: "已核准", intervals: shifts,
};
const reviewing = { ...approved, progress: "審核中" };
const selection = { caseNumber: approved.caseNumber };
const dates = { dates: { from: "2027-01-01", to: "2027-01-05" } };

test("withdrawal requires a unique original and hands off the complete case", async () => {
  let looks = 0;
  const handoffs: unknown[] = [];
  const handoff = async (plan: unknown) => { handoffs.push(plan); return true; };
  expect(await prepareCancellation({}, undefined, {
    find: async () => { looks++; return [reviewing]; }, handoff,
  })).toEqual({ status: "needs_input" });
  expect(looks).toBe(0);
  expect(await prepareCancellation(dates, undefined, {
    find: async () => [reviewing, { ...reviewing, caseNumber: "DEMO-002" }], handoff,
  })).toEqual({ status: "needs_confirmation" });
  expect(handoffs).toEqual([]);

  const result = await prepareCancellation(selection, [shifts[1]], { find: async () => [reviewing], handoff });
  expect(result).toMatchObject({
    status: "ready_for_review", plan: { action: "withdraw", section: "case-query", progress: "審核中", affected: shifts },
  });
  expect(handoffs).toHaveLength(1);
  if (result.status !== "ready_for_review") throw Error("missing handoff");
  expect(verifyCancellation(result.plan)).toEqual({ status: "pending_verification" });
  expect(verifyCancellation(result.plan, { ...selection, outcome: "abandoned" })).toEqual({ status: "abandoned" });
  expect(verifyCancellation(result.plan, { caseNumber: "DEMO-002", outcome: "withdrawn" }))
    .toEqual({ status: "pending_verification" });
  expect(verifyCancellation(result.plan, { ...selection, outcome: "withdrawn" }))
    .toEqual({ status: "verified", confirmed: shifts });
});

test("cancellation preserves original approval and only accepts confirmed selected intervals", async () => {
  const handoff = async () => true;
  const result = await prepareCancellation(selection, [shifts[1], shifts[3]], { find: async () => [approved], handoff });
  expect(result).toMatchObject({
    status: "ready_for_review", plan: {
      action: "cancel", section: "cancel", progress: "未送審", original: { progress: "已核准" },
      affected: [shifts[1], shifts[3]],
    },
  });
  if (result.status !== "ready_for_review") throw Error("missing handoff");
  expect(verifyCancellation(result.plan, { ...selection, outcome: "cancelled", intervals: [shifts[1]] }))
    .toEqual({ status: "partial", confirmed: [shifts[1]], remaining: [shifts[3]] });
  expect(verifyCancellation(result.plan, { ...selection, outcome: "cancelled", intervals: [shifts[0]] }))
    .toEqual({ status: "pending_verification" });
  expect(await prepareCancellation(selection, [shifts[1]], {
    find: async () => [{ ...approved, progress: "已撤案" }], handoff,
  })).toEqual({ status: "needs_confirmation" });
  expect(await prepareCancellation(selection, [shifts[1]], { find: async () => [approved], handoff: async () => false }))
    .toEqual({ status: "needs_confirmation" });
});

test("an approved same-institution change hands off selected intervals under draft change status", async () => {
  const plans: unknown[] = [];
  const changes = [shifts[1], shifts[3]].map(original => ({
    original, replacement: { ...original, endAt: original.endAt.replace("12:00", "13:00") },
  }));
  const actions = {
    find: async () => [approved],
    handoff: async (plan: unknown) => { plans.push(plan); return true; },
    cancellation: async () => { throw new Error("unexpected cancellation"); },
    prepareRegistration: async () => { throw new Error("unexpected registration"); },
  };
  expect(await prepareChange(selection, changes, actions)).toEqual({ status: "ready_for_review", action: "change" });
  expect(plans).toEqual([{ original: approved, progress: "未送審", changes }]);
  expect(await prepareChange(dates, changes, {
    ...actions, find: async () => [approved, { ...approved, caseNumber: "DEMO-002" }],
  })).toEqual({ status: "needs_confirmation" });
  expect(plans).toHaveLength(1);
});

test("reapplication waits for verified withdrawal or cancellation and preserves unaffected dates", async () => {
  const replacement = { ...shifts[1], institutionCode: "NEW-DEMO" };
  const edit = [{ original: shifts[1], replacement }];
  for (const original of [reviewing, approved]) {
    const expected = original === reviewing ? shifts : [shifts[1]];
    const plans: unknown[] = [];
    const applications: (readonly Interval[])[] = [];
    const actions = {
      find: async () => [original],
      handoff: async () => { throw new Error("unexpected direct change"); },
      cancellation: async (plan: unknown) => { plans.push(plan); return undefined; },
      prepareRegistration: async (intervals: readonly Interval[]) => { applications.push(intervals); return true; },
    };
    expect(await prepareChange(selection, edit, actions)).toEqual({ status: "pending_verification" });
    expect(applications).toEqual([]);
    expect(plans).toEqual([{ original, action: original === reviewing ? "withdraw" : "cancel", affected: expected }]);

    const evidence = { originalCaseNumber: original.caseNumber, confirmed: expected };
    expect(await prepareChange(selection, edit, {
      ...actions, cancellation: async () => ({ ...evidence, confirmed: expected.slice(1) }),
    })).toEqual({ status: "pending_verification" });
    expect(applications).toEqual([]);
    expect(await prepareChange(selection, edit, { ...actions, cancellation: async () => evidence }))
      .toEqual({ status: "ready_for_review", action: "register" });
    expect(applications).toEqual([original === reviewing ? [shifts[0], replacement, ...shifts.slice(2)] : [replacement]]);
  }
});

test("a mixed approved change does not silently route same-institution edits through cancellation", async () => {
  let handoffs = 0;
  const changes = [
    { original: shifts[0], replacement: { ...shifts[0], institutionCode: "NEW-DEMO" } },
    { original: shifts[1], replacement: { ...shifts[1], endAt: shifts[1].endAt.replace("12:00", "13:00") } },
  ];
  expect(await prepareChange(selection, changes, {
    find: async () => [approved],
    handoff: async () => { handoffs++; return true; },
    cancellation: async () => { handoffs++; return undefined; },
    prepareRegistration: async () => { handoffs++; return true; },
  })).toEqual({ status: "needs_confirmation" });
  expect(handoffs).toBe(0);
});
