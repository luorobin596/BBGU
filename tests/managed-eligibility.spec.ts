import { test, expect } from "@playwright/test";
import { runRemoval, removalServices } from "../src/cli/removal";
import { CaseStore } from "../src/records/store";
import { registrationListEvidence } from "../src/workflows/case-query";
import { checkShifts } from "../src/workflows/check-shifts";
import { runRegistration } from "../src/workflows/register";
import { shifts, visit } from "./register-fixture";

const original = shifts[0];
const overlap = { ...original, startAt: "2026-12-03T10:00" };
const adjacent = { ...original, startAt: original.endAt, endAt: "2026-12-03T13:00" };
const draft = { caseNumber: "DEMO-1", progress: "未送審", submittedDate: null };
const changes = [{ original, replacement: { code: "A", name: "甲機構", times: [
  { startDate: "2026-12-03", endDate: "2026-12-03", startTime: "1300", endTime: "1500" }] } }];

for (const source of ["native", "user", "platform"] as const) {
  test("open and overlapping drafts block registration until removal: " + source, async ({}, info) => {
    const db = new CaseStore(info.outputPath("db"));
    try {
      const revision = db.registrationRevision();
      const id = source === "native" ? db.prepare("register", [original]) : db.adoptCase(draft, [original], ["甲機構"], source);
      if (source === "native") {
        db.recordPreview(id, draft.caseNumber);
        db.reportPreview(id, "未送審");
      }
      expect(db.findOpenRegistrations([original])).toEqual([id]);
      expect(db.claimRegistration([overlap], revision).existing).toEqual([id]);
      expect(db.findOpenRegistrations([adjacent, { ...original, institutionCode: "B" }])).toEqual([]);
      const [blocked] = await runRegistration(db, [[{ ...visit("A", [original]), code: "A" }]], {
        search: async () => ({ complete: true, cases: [] }), prepare: async () => { throw Error("unexpected"); },
      });
      expect(blocked.localId).toBe(id);
      db.recordRemoval(id, draft.caseNumber, "未送審");
      expect(db.findOpenRegistrations([overlap])).toEqual([]);
      expect(db.read(id)?.progress).toBe("已刪除");
    } finally { db.close(); }
  });
}

for (const source of ["user", "platform"] as const) {
  test("submitted preflight compares without upgrading evidence: " + source, async ({}, info) => {
    const db = new CaseStore(info.outputPath("db"));
    try {
      const review = { ...draft, progress: "審核中", submittedDate: "2026-12-01" };
      const revision = db.registrationRevision();
      const id = db.adoptCase(review, [original], ["甲機構"], source);
      expect(db.claimRegistration([original], revision).existing).toEqual([id]);
      const list = { total: 1, cases: [{ caseNumber: draft.caseNumber, progress: review.progress, rocSubmittedDate: "1151201" }] };
      for (const purpose of ["preflight", "reapply"] as const) {
        expect(await checkShifts([original, overlap, adjacent], async () => registrationListEvidence(db, list, purpose)))
          .toEqual(["duplicate", "overlap", "clear"]);
      }
      const unknown = { total: 1, cases: [{ ...list.cases[0], caseNumber: "UNKNOWN" }] };
      expect(await checkShifts([adjacent], async () => registrationListEvidence(db, unknown, "reapply")))
        .toEqual(["pending_verification"]);
      if (source === "user") expect(registrationListEvidence(db, list).cases[0].actual).toBeUndefined();
      expect(db.read(id)?.detailSource).toBe(source);
      db.recordRemoval(id, draft.caseNumber, "審核中");
      expect(db.findOpenRegistrations([original], revision)).toEqual([]);
    } finally { db.close(); }
  });
}

for (const command of ["change", "cancel"] as const) {
  for (const mode of ["draft", "review", "missing", "conflict", "incomplete", "approved", "unknown", "unreadable"] as const) {
    test(command + " checks all shifts before handoff: " + mode, async ({}, info) => {
      const createStore = () => new CaseStore(info.outputPath("db"));
      const store = createStore();
      if (mode !== "missing") store.saveInstitution({ code: "A", name: "甲機構", aliases: [], city: "臺北市", district: "中正區", category: "醫事機構" });
      const bound = mode !== "unknown" && mode !== "unreadable";
      const review = ["review", "conflict", "approved"].includes(mode);
      const row = review ? { ...draft, progress: "審核中", submittedDate: "2026-12-01" } : draft;
      if (bound) store.adoptCase(row, [original], ["甲機構"], "user");
      store.close();
      let handoffs = 0, registrations = 0, reads = 0, searches = 0;
      const page = { setDefaultTimeout() {} };
      await runRemoval(command, { caseNumber: draft.caseNumber, ...(command === "change" ? { changes } : {}) },
        () => {}, "request", {
          ...removalServices, createStore,
          openSession: async () => ({ context: { pages: () => [page] }, closed: Promise.resolve() } as never),
          createPortalNavigator: () => async () => {},
          inspectQueryPage: async (_, query) => {
            searches++;
            if (mode === "approved" && query.progress[0] === "審核中") return { total: 0, cases: [] };
            return { total: mode === "incomplete" && searches === 2 ? 2 : 1, cases: [{
              caseNumber: draft.caseNumber, progress: query.progress[0],
              rocSubmittedDate: mode === "conflict" ? "1151202" : review ? "1151201" : null,
            }] };
          },
          readSupportIntervals: async () => {
            reads++;
            if (mode === "unreadable" || bound) throw Error("unavailable detail page");
            return [];
          },
          handoffRemoval: async (_, plan, names, source) => {
            expect(plan.action).toBe(review ? "withdraw" : "delete");
            expect(plan.affected).toEqual([original]);
            expect(names).toEqual(["甲機構"]);
            expect(source).toBe("本人核實");
            handoffs++;
          },
          waitForRemoval: async () => false,
          runRegisterCommand: async () => { registrations++; },
        });
      const saved = createStore();
      try {
        expect(reads).toBe(bound ? 0 : 1);
        expect(handoffs).toBe(mode === "draft" || mode === "review" || (mode === "missing" && command === "cancel") ? 1 : 0);
        if (mode === "missing" && command === "change") {
          expect(saved.removalResult("request").status).toBe("needs_input");
          expect(saved.findByNumber(draft.caseNumber)?.progress).toBe("未送審");
        }
        expect(registrations).toBe(0);
        const receipt = saved.removalResult("request");
        if (!bound) expect(receipt).toMatchObject({ status: "needs_confirmation",
          reason: mode === "unknown" ? "missing_confirmed_intervals" : "portal_details_unreadable" });
        if (mode === "approved") expect(receipt.status).toBe("approved_locked");
        if (mode === "conflict") expect(receipt.status).toBe("needs_confirmation");
        if (mode === "incomplete") expect(receipt.status).toBe("pending_verification");
        if (bound) expect(saved.findByNumber(row.caseNumber)).toMatchObject({
          progress: mode === "approved" ? "已核准" : row.progress, detailSource: "user" });
      } finally { saved.close(); }
    });
  }
}
