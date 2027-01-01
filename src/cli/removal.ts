import { randomUUID } from "node:crypto";
import { createPortalNavigator } from "../browser/portal.js";
import { openSession } from "../browser/session.js";
import { inspectQueryPage, readSupportIntervals, type ListQuery } from "../browser/query.js";
import { handoffRemoval, waitForRemoval } from "../browser/cancel.js";
import { CaseStore, sameIntervals, type Interval, type RemovalReason } from "../records/store.js";
import { locateCancellationTarget, saveApproval, verifyRemovalResult } from "../workflows/cancellation-target.js";
import { prepareCancellation, type CancellationPlan } from "../workflows/cancel.js";
import { prepareChange } from "../workflows/change.js";
import { uniqueShifts, validInterval } from "../workflows/original-registration.js";
import { sameShift } from "../workflows/check-shifts.js";
import { parseRemoval } from "../workflows/removal-input.js";
import { parseRegistration, parseSubmittedIntervals, registrationDetails, resolveRegistration } from "../workflows/register.js";
import { runRegisterCommand } from "../workflows/register-command.js";
import { parseLaunchInput } from "../workflows/register-launch-input.js";
import { checkKnownInstitutions } from "../workflows/institution-resolution.js";
import { portalSubmittedDate } from "../workflows/case-query.js";

export const removalServices = { openSession, createPortalNavigator, inspectQueryPage, readSupportIntervals,
  handoffRemoval, waitForRemoval, runRegisterCommand, createStore: () => new CaseStore() };

type RemovalReply = { status: string; launchId?: string; reason?: RemovalReason };

export async function runRemoval(command: "cancel" | "change", value: unknown,
  output: (reply: RemovalReply) => void, requestId?: string, services = removalServices, managed?: {
    accepted: () => void; preview: (page: import("playwright").Page) => void;
    confirm: (page: import("playwright").Page | undefined) => void;
  }) {
  let input;
  try { input = parseRemoval(command, value); } catch { throw Error("invalid_removal"); }
  const store = services.createStore();
  const open = services.createPortalNavigator();
  let session: Awaited<ReturnType<typeof openSession>> | undefined;
  const search = async (query: ListQuery) => {
    session ??= await services.openSession();
    const page = (session.control ?? session.context.pages()[0]);
    page.setDefaultTimeout(15_000);
    await open(page, "case-query", step => console.error(step));
    return services.inspectQueryPage(page, query);
  };
  let locked = false;
  let removed = false;
  const publish = (reply: RemovalReply) => {
    if (locked) return;
    if (requestId) store.updateRemoval(requestId, reply.status, reply.launchId, reply.reason);
    locked = reply.status === "approved_locked";
    output(reply);
  };
  const report = (status: string) => publish({ status: removed && status === "pending_verification"
    ? "removed_registration_pending" : status });
  try {
    checkKnownInstitutions(store, [...(input.changes ?? []).map(change => change.replacement), ...(input.institutions ?? [])]);
    if (requestId) {
      try { store.beginRemoval(requestId); }
      catch {
        // A duplicate or failed claim must never change a previous receipt.
        output({ status: "needs_verification" });
        return;
      }
      if (managed) managed.accepted();
      else process.send?.(requestId, () => {});
    }
    const target = await locateCancellationTarget(store, input, search,
      number => services.readSupportIntervals((session!.control ?? session!.context.pages()[0]), number));
    if (!target.candidate || !["located", "needs_confirmation"].includes(target.status)) return report(target.status);
    const { caseNumber, progress, rocSubmittedDate } = target.candidate;
    if (target.status === "needs_confirmation" && store.matchingRegistrations(input).some(row => row.progress !== "未送審"))
      return report("needs_confirmation");
    if (progress === "已核准") return report("approved_locked");
    if (input.progress && progress !== input.progress) return report("needs_confirmation");
    const local = store.matchingRegistrations(input)[0];
    const known = store.findByNumber(caseNumber);
    if (known && (known.category !== "register" || known.progress !== progress ||
        (local && local.caseNumber !== caseNumber))) return report("needs_confirmation");
    if (local && !local.caseNumber && (progress !== "未送審" || local.progress !== progress)) return report("needs_confirmation");
    if (known?.submittedDate && known.submittedDate !== portalSubmittedDate(rocSubmittedDate))
      return report("needs_confirmation");
    const filter = { category: "register" as const, caseNumber, progress: [progress] };
    const result = await search(filter);
    if (progress === "審核中" && result.total === 0 && !result.cases.length) {
      const approved = await search({ ...filter, progress: ["已核准"] });
      if (approved.total === 1 && approved.cases.length === 1 &&
          approved.cases[0].caseNumber === caseNumber && approved.cases[0].progress === "已核准") {
        saveApproval(store, approved.cases[0]);
        return report("approved_locked");
      }
    }
    const row = result.cases[0];
    if (result.total !== 1 || result.cases.length !== 1 || row.caseNumber !== caseNumber ||
        row.progress !== progress || row.rocSubmittedDate !== rocSubmittedDate) return report("pending_verification");
    const active = session!;
    const page = active.control ?? active.context.pages()[0];
    const record = known ?? local;
    const saved = record?.actual.length ? record.actual : record?.prefill ?? [];
    const stop = (reason: RemovalReason) => publish({ status: "needs_confirmation", reason });
    if (progress === "未送審" ? rocSubmittedDate !== null : !rocSubmittedDate)
      return report("needs_confirmation");
    // A bound case is identified by the list, independently of the detail link.
    let details: Interval[] = [];
    if (known) {
      if (!saved.length || !saved.every(validInterval) || !uniqueShifts(saved))
        return stop("missing_confirmed_intervals");
      const current = store.findByNumber(caseNumber);
      if (!current || current.localId !== known.localId || current.progress !== progress ||
          current.submittedDate !== (rocSubmittedDate ? portalSubmittedDate(rocSubmittedDate) : null) ||
          !sameIntervals(saved, current.actual.length ? current.actual : current.prefill))
        return report("needs_confirmation");
    } else {
      try {
        details = await services.readSupportIntervals(page, caseNumber, "removal");
      } catch {
        return stop("portal_details_unreadable");
      }
      if (!details.length) return stop("missing_confirmed_intervals");
      if (!details.every(validInterval) || !uniqueShifts(details))
        return stop("portal_details_unreadable");
      if (saved.length && !sameIntervals(saved, details))
        return stop("portal_details_mismatch");
    }
    const intervals = details.length ? details : saved;
    if (input.originalLocations?.some(mapping => {
      const original = intervals.find(shift => sameShift(shift, mapping.interval));
      if (!original) return true;
      const location = original.location;
      return location && (["name", "code", "city", "district", "kind", "locationId", "address", "optionKey"] as const)
        .some(key => mapping.location[key] !== undefined && mapping.location[key] !== location[key]);
    })) return stop("missing_confirmed_intervals");
    const names = intervals.map(shift => {
      if (shift.location) return shift.location.name;
      const matches = new Set(store.previewNames(originalId(), shift));
      const index = (known?.actual.length ? known.actual : known?.prefill ?? []).findIndex(item => sameShift(item, shift));
      if (index >= 0 && known?.institutionNames?.[index]) matches.add(known.institutionNames[index]!);
      const supplied = input.originalLocations?.filter(m => sameShift(m.interval, shift)) ?? [];
      if (supplied.length === 1) matches.add(supplied[0].location.name);
      return matches.size === 1 ? [...matches][0] : null;
    });
    function originalId() { return known?.localId ?? local?.localId ?? ""; }
    if (names.some(name => !name)) return stop("missing_confirmed_intervals");
    const source = details.length ? "平台核實" : record?.detailSource === "user" ? "本人核實"
      : record?.detailSource === "platform" ? "平台核實" : "本機登錄紀錄";
    if ((input.dates || input.institutionCode || input.locationId) && !intervals.some(shift =>
      (!input.institutionCode || input.institutionCode === shift.institutionCode) &&
      (!input.locationId || input.locationId === shift.location?.locationId) &&
      (!input.dates || (shift.startAt.slice(0, 10) <= input.dates.to && shift.endAt.slice(0, 10) >= input.dates.from))))
      return report("needs_confirmation");
    const original = { localId: known?.localId ?? local?.localId ?? randomUUID(), caseNumber, progress, intervals };
    const find = async () => [original];
    const remove = async (plan: CancellationPlan) => {
      console.log("已核對唯一案號，涉及全案 " + intervals.length + " 個時段。請在 Chrome 核對並親自確認。");
      managed?.confirm(page);
      const holdPopup = (popup: import("playwright").Page) => managed?.confirm(popup);
      if (managed) page.on("popup", holdPopup);
      try {
        await services.handoffRemoval(page, plan, names, source);
        if (requestId && progress === "未送審" && known)
          store.bindDraftHandoff(requestId, command, known.localId, caseNumber);
        if (requestId && progress === "審核中" && known)
          store.bindWithdrawal(requestId, command, known.localId);
        report("ready_for_review");
        if (!await services.waitForRemoval(page)) return;
      } finally {
        if (managed) page.off("popup", holdPopup);
      }
      const outcome = await verifyRemovalResult(store, caseNumber, plan.progress, search);
      if (outcome === "approved_locked") { report(outcome); return; }
      if (outcome === "pending_verification") return;
      managed?.confirm(undefined);
      if (known || local) store.recordRemoval(original.localId, caseNumber, plan.progress);
      removed = true;
      report(outcome);
      return { caseNumber, outcome } as const;
    };
    if (!input.changes) {
      const prepared = await prepareCancellation({ caseNumber }, { find, handoff: async () => true });
      if (prepared.status !== "ready_for_review") return report(prepared.status);
      if (!await remove(prepared.plan)) report("pending_verification");
      return;
    }
    const changes = input.changes.map(item => ({ original: item.original,
      replacement: parseSubmittedIntervals([item.replacement])[0] }));
    const visits = (shifts: readonly Interval[]) => shifts.map(shift => {
      const replacement = input.changes.find(item => sameShift(item.original, shift))?.replacement;
      if (replacement) return replacement;
      const mapped = input.originalLocations?.filter(item => sameShift(item.interval, shift)) ?? [];
      const legacy = input.institutions?.filter(item => item.code === shift.institutionCode) ?? [];
      const sameCode = shifts.filter(item => item.institutionCode === shift.institutionCode);
      const location = shift.location ?? mapped[0]?.location ?? (sameCode.length === 1 && legacy.length === 1 ? legacy[0] : undefined);
      if (!location) throw Error("missing_institution");
      return { name: location.name, code: shift.institutionCode, city: location.city, district: location.district,
        kind: location.kind, locationId: location.locationId, address: location.address, optionKey: location.optionKey,
        ...("distinctLocation" in location ? { distinctLocation: location.distinctLocation } : {}),
        times: [{ startDate: shift.startAt.slice(0,10), startTime: shift.startAt.slice(11).replace(":", ""),
        endDate: shift.endAt.slice(0,10), endTime: shift.endAt.slice(11).replace(":", "") }] };
    });
    // Freeze the complete target, including unchanged shifts, before any removal.
    const targets = visits(intervals);
    const parsed = parseRegistration(targets);
    const groups = await resolveRegistration(parsed, store,
      async () => { throw Error("missing_institution"); }, false, true);
    const registration = parseLaunchInput({ groups: registrationDetails(parsed, store) });
    const next = parseRegistration(registration.groups[0]);
    const changed = await prepareChange({ caseNumber }, changes, { find, cancellation: remove,
      prepareRegistration: async shifts => {
        const frozen = parseSubmittedIntervals(registration.groups[0]);
        if (shifts.length !== frozen.length || !shifts.every(shift => frozen.some(item => sameShift(shift,item)))) return false;
        const launchId = randomUUID();
        const grant = store.registerLaunches.begin(launchId, registration.snapshot, Date.now() + 60000);
        if (!grant || !store.registerLaunches.accept(grant)) return false;
        if (requestId) store.updateRemoval(requestId, "removed_registration_pending", launchId);
        let ready = false;
        await services.runRegisterCommand(active.context, store, { input: next }, console.error,
          (_error, stage) => {
            store.registerLaunches.recordWorkflowStop(launchId, stage);
            report("pending_verification");
          },
          result => {
            if (result.status === "ready_for_review") {
              ready = true;
              if (!requestId) console.log("重新登錄本機識別碼 " + result.localId);
              publish({ status: "registration_preview", launchId });
            }
          }, { localId: launchId, requireAll: true,
            preserved: intervals.filter(i => !input.changes.some(change => sameShift(change.original, i))) },
          open, managed && { control: page, onPreview: managed.preview });
        return ready;
      } });
    if (changed.status !== "ready_for_review") report(changed.status);
  } catch (error) {
    if (!removed && error instanceof Error && ["missing_institution", "incomplete_institution", "ambiguous_location"].includes(error.message))
      return report("needs_input");
    if (error instanceof Error && error.message === "institution_conflict") {
      output({ status: "institution_conflict" });
      return;
    }
    report("pending_verification");
  } finally {
    store.close();
    const active = session as Awaited<ReturnType<typeof openSession>> | undefined;
    if (active && !managed) await active.closed;
  }
}
