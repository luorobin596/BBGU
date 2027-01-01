import { offlineActive, offlineDirectory, requireProduction } from "../shared/mode.js";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { InstitutionRecords, type Institution, type InstitutionShift } from "./institutions.js";
import { initializeRecords } from "./migrations.js";
import { type LocationSnapshot } from "./locations.js";
import { SettingsRecords } from "./settings.js";
import { RegisterLaunchRecords } from "./register-launches.js";

export type RemovalReason = "portal_details_unreadable" | "portal_details_mismatch" | "missing_confirmed_intervals";
export type Category = "register" | "change" | "cancel";
type State = "prepared" | "ready_for_review" | "pending_verification" | "submitted";

// Local Taiwan wall times, YYYY-MM-DDTHH:mm.
export interface Interval {
  institutionCode: string;
  startAt: string;
  endAt: string;
  location?: LocationSnapshot;
}

export type MissingDraft = {
  handoff?: { requestId: string; operation: "cancel" | "change" };
  localId: string; caseNumber: string; intervals: Interval[]; revision: number; lastCheckedAt: string | null;
};

export interface VerifiedCase {
  caseNumber: string;
  category: Category;
  progress: string;
  submittedDate: string;
  actual: Interval[];
}

interface CaseRow {
  localId: string;
  category: Category;
  caseNumber: string | null;
  state: State;
  progress: string | null;
  submittedDate: string | null;
  lastCheckedAt: string | null;
  createdAt: string;
}

export function defaultCaseFile() {
  requireProduction();
  const base = process.platform === "win32"
    ? process.env.LOCALAPPDATA || join(homedir(), "AppData", "Local")
    : process.platform === "darwin" ? join(homedir(), "Library", "Application Support")
    : process.env.XDG_DATA_HOME || join(homedir(), ".local", "share");
  return join(base, "BBGU", "records", "cases.sqlite");
}

export class CaseStore {
  readonly #db: DatabaseSync;
  readonly #institutions: InstitutionRecords;
  readonly settings: SettingsRecords;
  readonly registerLaunches: RegisterLaunchRecords;

  constructor(file = defaultCaseFile(), private readonly now = () => new Date()) {
    if (offlineActive() && file !== join(offlineDirectory, "cases.sqlite")) throw Error("offline_only");
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    this.#db = new DatabaseSync(file);
    this.#institutions = new InstitutionRecords(this.#db);
    this.settings = new SettingsRecords(this.#db, this.#institutions);
    this.registerLaunches = new RegisterLaunchRecords(this.#db);
    try {
      this.#db.exec("PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;");
      initializeRecords(this.#db);
    } catch (error) {
      this.close();
      throw error;
    }
  }

  close() { this.#db.close(); }

  saveInstitution(institution: Institution) { this.#institutions.saveInstitution(institution); }
  findInstitutions(name?: string) { return this.#institutions.findInstitutions(name); }
  findInstitutionByCode(code: string) { return this.#institutions.findByCode(code); }

  saveInstitutionShift(code: string, shift: InstitutionShift) { this.#institutions.saveShift(code, shift); }
  findInstitutionShifts(code: string, name?: string) { return this.#institutions.findShifts(code, name); }
  findSavedLocations(query?: { name?: string; code?: string; locationId?: string }) {
    return this.#institutions.findLocations(query);
  }
  findLocations(code?: string) { return this.#institutions.locations.find(code); }
  findLocationShifts(locationId: string, name?: string) { return this.#institutions.findLocationShifts(locationId, name); }
  findLocationSnapshots(locationId: string): LocationSnapshot[] {
    return this.#db.prepare("SELECT DISTINCT snapshot FROM case_locations WHERE locationId=?").all(locationId)
      .map(row => JSON.parse(String(row.snapshot)) as LocationSnapshot);
  }

  // Only call with the two platform-verified latest successful Register submissions.
  private transaction<T>(operation: () => T, begin = "BEGIN IMMEDIATE"): T {
    this.#db.exec(begin);
    try {
      const result = operation();
      this.#db.exec("COMMIT");
      return result;
    } catch (error) {
      this.#db.exec("ROLLBACK");
      throw error;
    }
  }

  private recordEvent(localId: string, result: State, at: string) {
    this.#db.prepare("INSERT INTO events(localId, occurredAt, result) VALUES(?, ?, ?)").run(localId, at, result);
  }

  private replaceIntervals(localId: string, source: "prefill" | "actual", intervals: Interval[]) {
    const previous = this.#db.prepare(`SELECT institutionCode,startAt,endAt,snapshot FROM case_locations
      WHERE localId=? ORDER BY CASE source WHEN 'prefill' THEN 1 ELSE 0 END`).all(localId);
    const key = (i: { institutionCode: string; startAt: string; endAt: string }) =>
      JSON.stringify([i.institutionCode, i.startAt, i.endAt]);
    const snapshots = new Map(previous.map(row => [key(row as unknown as Interval), String(row.snapshot)]));
    this.#db.prepare("DELETE FROM intervals WHERE localId=? AND source=?").run(localId, source);
    const insert = this.#db.prepare(`INSERT INTO intervals VALUES(?, ?, ?, ?, ?)
      ON CONFLICT(localId, source, institutionCode, startAt, endAt) DO NOTHING`);
    const insertLocation = this.#db.prepare("INSERT INTO case_locations VALUES(?,?,?,?,?,?,?)");
    for (const interval of intervals) {
      for (const value of [interval.startAt, interval.endAt]) {
        if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(value) ||
            new Date(value + ":00Z").toISOString().slice(0, 16) !== value) throw Error("invalid_interval");
      }
      const added = insert.run(localId, source, interval.institutionCode, interval.startAt, interval.endAt);
      const prior = snapshots.get(key(interval));
      const location = interval.location ?? (prior ? JSON.parse(prior) as LocationSnapshot : undefined);
      if (added.changes && location) {
        if (location.code !== interval.institutionCode) throw Error("location_identity_conflict");
        this.#institutions.locations.put(location);
        insertLocation.run(localId, source, interval.institutionCode, interval.startAt, interval.endAt,
          location.locationId, JSON.stringify(location));
      }
    }
  }

  prepare(category: Category, intervals: Interval[]): string {
    if (!intervals.length) throw Error("missing_intervals");
    return this.transaction(() => this.insertPrepared(category, intervals));
  }

  registrationRevision() {
    return Number(this.#db.prepare("SELECT coalesce(max(id), 0) AS revision FROM events").get()?.revision);
  }

  findOpenRegistrations(intervals: Interval[], checkedThrough?: number) {
    const find = this.#db.prepare(`SELECT DISTINCT c.localId FROM cases c JOIN intervals i USING(localId)
      WHERE c.category='register' AND i.source=CASE WHEN c.state='submitted' THEN 'actual' ELSE 'prefill' END AND i.institutionCode=?
      AND i.startAt < ? AND i.endAt > ?
      AND coalesce(c.progress,'') NOT IN ('已刪除','申請撤案')
      AND ((c.state <> 'submitted' AND (c.caseNumber IS NULL OR c.progress='未送審'
          OR EXISTS (SELECT 1 FROM events e WHERE e.localId=c.localId AND e.result='preview_number')))
        OR EXISTS (SELECT 1 FROM events e WHERE e.localId=c.localId AND e.id > ?
          AND (e.result='submitted' OR EXISTS (SELECT 1 FROM case_adoptions a WHERE a.localId=c.localId))))`);
    return [...new Set(intervals.flatMap(interval =>
      find.all(interval.institutionCode, interval.endAt, interval.startAt, checkedThrough ?? null)
        .map(row => String(row.localId))))];
  }

  claimRegistration(intervals: Interval[], checkedThrough: number, launch?: { localId: string; groupIndex: number }) {
    if (!intervals.length) throw Error("missing_intervals");
    return this.transaction(() => {
      const existing = this.findOpenRegistrations(intervals, checkedThrough);
      if (existing.length) return { existing };
      const localId = this.insertPrepared("register", intervals);
      if (launch) this.registerLaunches.link(launch.localId, launch.groupIndex, localId);
      return { localId, existing };
    });
  }

  private insertPrepared(category: Category, intervals: Interval[]) {
    const localId = randomUUID();
    const at = this.now().toISOString();
    this.#db.prepare("INSERT INTO cases(localId, category, state, createdAt) VALUES(?, ?, 'prepared', ?)")
      .run(localId, category, at);
    this.replaceIntervals(localId, "prefill", intervals);
    this.recordEvent(localId, "prepared", at);
    return localId;
  }

  mark(localId: string, state: "ready_for_review" | "pending_verification", allowSubmitted = false) {
    return this.transaction(() => {
      const row = this.#db.prepare("SELECT state FROM cases WHERE localId=?").get(localId);
      if (row?.state === "submitted" && allowSubmitted) return "submitted" as const;
      if (!row || row.state === "submitted" || (row.state === "pending_verification" && state === "ready_for_review"))
        throw Error("invalid_transition");
      if (row.state === state) return state;
      this.#db.prepare("UPDATE cases SET state=? WHERE localId=?").run(state, localId);
      this.recordEvent(localId, state, this.now().toISOString());
      return state;
    });
  }

  // localId is supplied only after the caller uniquely reconciles a local draft.
  syncSubmitted(data: VerifiedCase, localId?: string): string {
    this.validateSubmitted(data);
    return this.syncPlatformCase(data, "submitted", data.actual, localId);
  }

  confirmRegistration(data: VerifiedCase, localId: string, source: "platform" | "user" = "platform") {
    this.validateSubmitted(data);
    if (data.category !== "register") throw Error("case_identity_conflict");
    return this.syncPlatformCase(data, "submitted", data.actual, localId, source);
  }

  private validateSubmitted(data: VerifiedCase) {
    if (data.progress === "未送審" || !data.actual.length || !data.progress.trim() || !/^\d{4}-\d\d-\d\d$/.test(data.submittedDate) ||
        new Date(data.submittedDate).toISOString().slice(0, 10) !== data.submittedDate) throw Error("incomplete_case");
  }

  previewNames(localId: string, shift: Interval): string[] {
    const snapshot = this.#db.prepare(`SELECT snapshot FROM case_locations WHERE localId=? AND institutionCode=?
      AND startAt=? AND endAt=? ORDER BY CASE source WHEN 'actual' THEN 0 ELSE 1 END LIMIT 1`)
      .get(localId, shift.institutionCode, shift.startAt, shift.endAt);
    if (snapshot) return [(JSON.parse(String(snapshot.snapshot)) as LocationSnapshot).name];
    const row = this.#db.prepare(`SELECT r.input,l.groupIndex FROM register_launch_cases l
      JOIN register_launches r ON l.launchId=r.localId WHERE l.caseId=?`).get(localId);
    if (!row || typeof row.input !== "string") return [];
    try {
      const group = JSON.parse(row.input).groups[Number(row.groupIndex)];
      return group.flatMap((visit: { name: string; code?: string; times: {
        startDate: string; startTime: string; endDate: string; endTime: string }[] }) =>
        (!visit.code || visit.code === shift.institutionCode) && visit.times.some(time =>
          time.startDate + "T" + time.startTime === shift.startAt.replace(":", "") &&
          time.endDate + "T" + time.endTime === shift.endAt.replace(":", "")) ? [visit.name] : []);
    } catch { return []; }
  }

  recordPreview(localId: string, number: string | null) {
    return this.transaction(() => {
      const at = this.now().toISOString();
      const value = number?.trim();
      const bound = value && this.#db.prepare(`UPDATE cases SET caseNumber=?,state='ready_for_review'
        WHERE localId=? AND category='register' AND state='prepared' AND caseNumber IS NULL
        AND NOT EXISTS (SELECT 1 FROM cases WHERE caseNumber=?)`).run(value, localId, value).changes;
      if (!bound) {
        const pending = this.#db.prepare(`UPDATE cases SET state='pending_verification'
          WHERE localId=? AND category='register' AND state='prepared' AND caseNumber IS NULL`).run(localId);
        if (!pending.changes) throw Error("invalid_transition");
      }
      this.recordEvent(localId, "ready_for_review", at);
      if (bound) this.#db.prepare("INSERT INTO events(localId,occurredAt,result) VALUES(?,?,'preview_number')").run(localId, at);
      else this.recordEvent(localId, "pending_verification", at);
      return Boolean(bound);
    });
  }

  bindPreviewDraft(localId: string, caseNumber: string) {
    return this.transaction(() => {
      const at = this.now().toISOString();
      const result = this.#db.prepare(`UPDATE cases SET caseNumber=?,progress='未送審',lastCheckedAt=?
        WHERE localId=? AND category='register' AND caseNumber IS NULL AND submittedDate IS NULL
        AND state IN ('ready_for_review','pending_verification') AND (progress IS NULL OR progress='未送審')
        AND EXISTS (SELECT 1 FROM events WHERE localId=? AND result='ready_for_review')`)
        .run(caseNumber, at, localId, localId);
      if (!result.changes) throw Error("case_identity_conflict");
      this.#db.prepare("INSERT INTO events(localId,occurredAt,result) VALUES(?,?,?)").run(localId, at, "verified:未送審");
      return localId;
    });
  }

  syncDraft(data: Pick<VerifiedCase, "caseNumber" | "category">, prefill: Interval[]) {
    return this.syncPlatformCase({ ...data, progress: "未送審", submittedDate: null }, "prepared", prefill);
  }

  refreshSubmittedProgress(category: Category, cases: Pick<VerifiedCase, "caseNumber" | "progress" | "submittedDate">[]) {
    if (!cases.length) return;
    this.transaction(() => {
      const checkedAt = this.now().toISOString();
      const update = this.#db.prepare(`UPDATE cases SET progress=?, lastCheckedAt=?
        WHERE caseNumber=? AND category=? AND submittedDate=? AND state='submitted'`);
      for (const row of cases) update.run(row.progress, checkedAt, row.caseNumber, category, row.submittedDate);
    });
  }

  private syncPlatformCase(
    data: Pick<VerifiedCase, "caseNumber" | "category" | "progress"> & { submittedDate: string | null },
    state: "prepared" | "submitted", intervals: Interval[], localId?: string, confirmation?: "platform" | "user",
  ): string {
    return this.transaction(() => {
      const existing = this.#db.prepare("SELECT localId, category, state, submittedDate FROM cases WHERE caseNumber=?").get(data.caseNumber);
      if (existing && existing.category !== data.category) throw Error("case_identity_conflict");
      if (existing?.state === "submitted" && state === "prepared") throw Error("stale_draft");
      let id = localId ?? (existing ? String(existing.localId) : randomUUID());
      const now = this.now();
      const at = now.toISOString();
      if (localId) {
        const draft = this.#db.prepare("SELECT category, caseNumber, state FROM cases WHERE localId=?").get(localId);
        if (!draft || draft.category !== data.category || (draft.caseNumber && draft.caseNumber !== data.caseNumber))
          throw Error("case_identity_conflict");
        const linked = this.#db.prepare("SELECT canonicalId FROM registration_links WHERE localId=?").get(localId);
        if (linked && linked.canonicalId !== existing?.localId) throw Error("case_identity_conflict");
        if (confirmation === "user" && existing?.state === "submitted") {
          const intervalKey = ({ institutionCode, startAt, endAt }: Interval) => JSON.stringify([institutionCode, startAt, endAt]);
          const expected = new Set(intervals.map(intervalKey));
          const actual = this.#db.prepare(`SELECT institutionCode,startAt,endAt FROM intervals
            WHERE localId=? AND source='actual'`).all(existing.localId) as unknown as Interval[];
          if (existing.submittedDate !== data.submittedDate || actual.length !== expected.size ||
              actual.some(interval => !expected.has(intervalKey(interval)))) throw Error("case_identity_conflict");
          if (linked || localId === existing.localId) return localId;
        }
        if (existing && localId !== existing.localId) {
          if (!confirmation || existing.state !== "submitted" || (!linked && draft.state === "submitted") ||
              this.#db.prepare("SELECT 1 FROM intervals WHERE localId=? AND source='prefill'").get(existing.localId))
            throw Error("case_identity_conflict");
          id = String(existing.localId);
          if (!linked) {
            this.#db.prepare("INSERT INTO registration_links VALUES(?, ?)").run(localId, id);
            this.#db.prepare("UPDATE cases SET state='submitted', lastCheckedAt=? WHERE localId=?").run(at, localId);
            this.recordEvent(localId, "submitted", at);
          }
          if (confirmation === "user") return localId;
        }
      }
      this.#db.prepare(`INSERT INTO cases(localId, category, state, caseNumber, progress, submittedDate, lastCheckedAt, createdAt)
        VALUES(?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(localId) DO UPDATE SET state=excluded.state, caseNumber=excluded.caseNumber,
        progress=excluded.progress, submittedDate=excluded.submittedDate, lastCheckedAt=excluded.lastCheckedAt`)
        .run(id, data.category, state, data.caseNumber, data.progress, data.submittedDate, at, at);
      if (this.#db.prepare("SELECT 1 FROM case_adoptions WHERE localId=?").get(id)) {
        const prior = this.#db.prepare("SELECT institutionCode,startAt,endAt FROM intervals WHERE localId=? AND source=?")
          .all(id,existing?.state === "submitted" ? "actual" : "prefill") as unknown as Interval[];
        if (!sameIntervals(prior, intervals) || confirmation === "user") throw Error("case_identity_conflict");
        this.#db.prepare("UPDATE case_adoptions SET source='platform' WHERE localId=?").run(id);
      }
      this.replaceIntervals(id, state === "submitted" ? "actual" : "prefill", intervals);
      if (confirmation === "user" && intervals.every(i => i.location))
        this.#db.prepare("INSERT INTO case_adoptions VALUES(?,?,?)").run(id, "user",
          JSON.stringify(intervals.map(i => ({ ...i, name: i.location!.name }))));
      this.recordEvent(id, state, at);
      return id;
    });
  }

  beginRemoval(requestId: string) {
    this.#db.prepare("INSERT INTO removal_requests(requestId,status) VALUES(?, 'started')").run(requestId);
  }

  updateRemoval(requestId: string, status: string, launchId?: string, reason?: RemovalReason) {
    this.transaction(() => {
      this.#db.prepare("UPDATE removal_requests SET status=?,launchId=coalesce(?,launchId) WHERE requestId=?")
        .run(status, launchId ?? null, requestId);
      this.#db.prepare("DELETE FROM removal_reasons WHERE requestId=?").run(requestId);
      if (reason) this.#db.prepare("INSERT INTO removal_reasons VALUES(?,?)").run(requestId, reason);
    });
  }

  bindDraftHandoff(requestId: string, operation: "cancel" | "change", localId: string, caseNumber: string) {
    this.#db.prepare(`INSERT INTO draft_handoffs(requestId,operation,localId,caseNumber,revision)
      SELECT ?,?,localId,caseNumber,(SELECT max(id) FROM events WHERE localId=c.localId)
      FROM cases c WHERE localId=? AND caseNumber=? AND progress='未送審' AND submittedDate IS NULL`)
      .run(requestId, operation, localId, caseNumber);
  }

  bindWithdrawal(requestId: string, operation: "cancel" | "change", localId: string) {
    this.#db.prepare(`INSERT INTO withdrawal_handoffs
      SELECT ?,?,localId,caseNumber,submittedDate FROM cases WHERE localId=? AND category='register'
      AND progress='審核中' AND caseNumber IS NOT NULL AND submittedDate IS NOT NULL`)
      .run(requestId, operation, localId);
  }

  confirmCancelledWithdrawal(requestId: string, localId: string, caseNumber: string, submittedDate: string) {
    return this.#db.prepare(`UPDATE removal_requests SET status='not_applied'
      WHERE requestId=? AND status='pending_verification' AND launchId IS NULL AND EXISTS (
        SELECT 1 FROM withdrawal_handoffs h JOIN cases c USING(localId,caseNumber,submittedDate)
        WHERE h.requestId=removal_requests.requestId AND h.localId=? AND h.caseNumber=? AND h.submittedDate=?
        AND c.category='register' AND c.progress='審核中')`)
      .run(requestId, localId, caseNumber, submittedDate).changes === 1;
  }

  removalResult(requestId: string) {
    const row = this.#db.prepare("SELECT status,launchId,reason,operation,caseNumber FROM removal_requests LEFT JOIN removal_reasons USING(requestId) LEFT JOIN draft_handoffs USING(requestId) WHERE requestId=?").get(requestId);
    const withdrawal = this.#db.prepare("SELECT operation,caseNumber FROM withdrawal_handoffs WHERE requestId=?").get(requestId);
    const stop = row?.launchId && row.status === "removed_registration_pending"
      ? this.#db.prepare("SELECT step FROM register_launch_stops WHERE localId=?").get(row.launchId) : undefined;
    return row ? { ...withdrawal, ...stop, status: String(row.status), launchId: row.launchId ?? undefined,
      ...(row.operation ? { operation: row.operation, caseNumber: row.caseNumber,
        ...(row.status === "pending_verification" ? { reason: "deletion_unverified" } : {}) } : {}),
      ...(row.reason ? { reason: row.reason } : {}) } : { status: "not_found" };
  }

  removalHistory(caseNumber: string) {
    return this.#db.prepare(`SELECT requestId, operation, status FROM (
      SELECT h.requestId, h.operation, r.status, r.rowid AS sequence FROM draft_handoffs h
        JOIN removal_requests r USING(requestId) WHERE h.caseNumber=?
      UNION ALL
      SELECT h.requestId, h.operation, r.status, r.rowid AS sequence FROM withdrawal_handoffs h
        JOIN removal_requests r USING(requestId) WHERE h.caseNumber=?
    ) ORDER BY sequence DESC LIMIT 5`).all(caseNumber) as unknown as
      { requestId: string; operation: "cancel" | "change"; status: string }[];
  }

  // Read the same identity and all prefilled shifts before the search and again under the write lock.
  private draftSnapshot(localId: string, caseNumber: string): MissingDraft | undefined {
    const row = this.#db.prepare(`SELECT lastCheckedAt, (SELECT max(id) FROM events WHERE localId=c.localId) AS revision
      FROM cases c WHERE localId=? AND category='register' AND caseNumber=? AND progress='未送審'
      AND submittedDate IS NULL AND state!='submitted'`).get(localId, caseNumber);
    if (!row?.revision) return;
    const intervals = this.#db.prepare(`SELECT institutionCode,startAt,endAt FROM intervals
      WHERE localId=? AND source='prefill' ORDER BY startAt,endAt,institutionCode`).all(localId) as unknown as Interval[];
    const last = this.#db.prepare(`SELECT h.requestId,h.operation,h.revision,r.status FROM draft_handoffs h
      JOIN removal_requests r USING(requestId) WHERE h.localId=? AND h.caseNumber=?
      ORDER BY h.rowid DESC LIMIT 1`).get(localId, caseNumber);
    const handoff = last?.status === "pending_verification" && last.revision === row.revision
      ? { requestId: String(last.requestId), operation: last.operation as "cancel" | "change" } : undefined;
    if (intervals.length) return { localId, caseNumber, ...(handoff && { handoff }), revision: Number(row.revision), lastCheckedAt: row.lastCheckedAt as string | null, intervals };
  }

  deletionCandidate(localId: string, caseNumber: string) {
    return this.transaction(() => this.draftSnapshot(localId, caseNumber), "BEGIN");
  }

  recordManualDeletion(expected: MissingDraft) {
    return this.transaction(() => {
      const { localId, caseNumber } = expected;
      const current = this.draftSnapshot(localId, caseNumber);
      if (!current || current.handoff?.requestId !== expected.handoff?.requestId ||
          current.handoff?.operation !== expected.handoff?.operation || current.revision !== expected.revision || current.lastCheckedAt !== expected.lastCheckedAt ||
          !sameIntervals(current.intervals, expected.intervals))
        throw Error("case_identity_conflict");
      const at = this.now().toISOString();
      this.#db.prepare("UPDATE cases SET progress='已刪除',lastCheckedAt=? WHERE localId=?").run(at, localId);
      const { handoff } = current;
      if (handoff) {
        const status = handoff.operation === "change" ? "removed_registration_pending" : "deleted";
        this.#db.prepare("UPDATE removal_requests SET status=? WHERE requestId=?").run(status, handoff.requestId);
      }
      this.#db.prepare("INSERT INTO events(localId,occurredAt,result) VALUES(?,?,?)")
        .run(localId, at, handoff ? "rechecked:已刪除" : "manual:已刪除");
      const saved = this.#db.prepare("SELECT caseNumber,progress FROM cases WHERE localId=?").get(localId);
      if (saved?.caseNumber !== caseNumber || saved.progress !== "已刪除") throw Error("case_identity_conflict");
      return { status: handoff ? "deletion_verified" : "manual_deletion_recorded", caseNumber, progress: saved.progress, intervals: current.intervals };
    });
  }

  recordRemoval(localId: string, caseNumber: string, expected: "審核中" | "未送審") {
    return this.transaction(() => {
      const progress = expected === "審核中" ? "申請撤案" : "已刪除";
      const at = this.now().toISOString();
      const saved = this.#db.prepare(`UPDATE cases SET progress=?,lastCheckedAt=?,caseNumber=?
        WHERE localId=? AND category='register' AND progress=? AND (caseNumber=? OR caseNumber IS NULL)`)
        .run(progress, at, caseNumber, localId, expected, caseNumber);
      if (!saved.changes) throw Error("case_identity_conflict");
      this.#db.prepare("INSERT INTO events(localId,occurredAt,result) VALUES(?,?,?)").run(localId, at, progress);
    });
  }

  reportRegistration(launchId: string, group: number, progress: "審核中" | "未送審") {
    const row = this.#db.prepare("SELECT caseId FROM register_launch_cases WHERE launchId=? AND groupIndex=?")
      .get(launchId, group - 1);
    if (!row) return { status: "needs_verification" };
    return this.reportPreview(String(row.caseId), progress);
  }

  reportPreview(caseId: string, progress: "審核中" | "未送審") {
    return this.transaction(() => {
      const row = this.#db.prepare(`SELECT c.localId,c.progress FROM cases c
        WHERE c.localId=? AND c.category='register' AND c.state IN ('ready_for_review','pending_verification')
        AND (c.caseNumber IS NULL OR EXISTS (SELECT 1 FROM events e WHERE e.localId=c.localId AND e.result='preview_number'))
        AND c.submittedDate IS NULL AND (c.progress IS NULL OR c.progress IN ('未送審','審核中')) AND EXISTS
        (SELECT 1 FROM events e WHERE e.localId=c.localId AND e.result='ready_for_review')`).get(caseId);
      if (!row || (row.progress === "審核中" && progress === "未送審")) return { status: "needs_verification" };
      const localId = String(row.localId);
      if (row.progress !== progress) {
        this.#db.prepare("UPDATE cases SET progress=? WHERE localId=?").run(progress, localId);
        this.#db.prepare("INSERT INTO events(localId,occurredAt,result) VALUES(?,?,?)")
          .run(localId, this.now().toISOString(), "reported:" + progress);
      }
      return { status: "recorded", localId, progress };
    });
  }

  matchingRegistrations(filter: { localId?: string; caseNumber?: string; dates?: { from: string; to: string }; institutionCode?: string; locationId?: string }) {
    return this.matchingCases("register", filter);
  }

  matchingCases(category: Category, filter: { localId?: string; caseNumber?: string; dates?: { from: string; to: string }; institutionCode?: string; locationId?: string }, history = false) {
    const { localId, caseNumber, dates, institutionCode, locationId } = filter;
    if (!localId && !caseNumber && !dates) return [];
    const rows = this.#db.prepare(`SELECT DISTINCT c.localId FROM cases c JOIN intervals i USING(localId)
      WHERE c.category=? AND (? OR coalesce(c.progress,'') NOT IN ('已刪除','申請撤案')) AND i.source=CASE WHEN c.state='submitted' THEN 'actual' ELSE 'prefill' END
      AND (? IS NULL OR c.localId=? OR c.localId=(SELECT canonicalId FROM registration_links WHERE localId=?))
      AND (? IS NULL OR c.caseNumber=?) AND (? IS NULL OR i.institutionCode=?)
      AND (? IS NULL OR EXISTS (SELECT 1 FROM case_locations l WHERE l.localId=i.localId AND l.source=i.source
        AND l.institutionCode=i.institutionCode AND l.startAt=i.startAt AND l.endAt=i.endAt AND l.locationId=?))
      AND (? IS NULL OR (substr(i.startAt,1,10)<=? AND substr(i.endAt,1,10)>=?))`)
      .all(category,Number(history && !!(localId || caseNumber)),localId ?? null,localId ?? null,localId ?? null,caseNumber ?? null,caseNumber ?? null,
        institutionCode ?? null,institutionCode ?? null,locationId ?? null,locationId ?? null,
        dates?.from ?? null,dates?.to ?? null,dates?.from ?? null);
    return rows.map(row => this.read(String(row.localId))!);
  }

  // A list row establishes progress, never actual intervals.
  refreshRegistrationStatus(prior: CaseRow, progress: string, submittedDate: string | null) {
    if (!prior.caseNumber || (progress === "未送審") !== (submittedDate === null)) return false;
    const result = this.#db.prepare(`UPDATE cases SET progress=?,submittedDate=?,lastCheckedAt=?
      WHERE category='register' AND localId=? AND caseNumber=? AND state=?
      AND progress IS ? AND submittedDate IS ? AND lastCheckedAt IS ?
      AND (submittedDate IS NULL OR submittedDate=?)
      AND (state!='submitted' OR ? IS NOT NULL)
      AND coalesce(progress,'') NOT IN ('已刪除','申請撤案')
      AND (progress IS NOT '已核准' OR ?='已核准')`)
      .run(progress, submittedDate, this.now().toISOString(), prior.localId, prior.caseNumber, prior.state,
        prior.progress, prior.submittedDate, prior.lastCheckedAt, submittedDate, submittedDate, progress);
    return result.changes === 1;
  }

  adoptionMatches(intervals: Interval[]) {
    const rows = this.#db.prepare(`SELECT localId,createdAt FROM cases WHERE category='register'
      AND caseNumber IS NULL AND state!='submitted' AND coalesce(progress,'未送審')='未送審'
      AND NOT EXISTS (SELECT 1 FROM registration_links r WHERE r.localId=cases.localId)
      ORDER BY createdAt,localId`).all();
    return rows.flatMap(row => {
      const saved = this.#db.prepare("SELECT institutionCode,startAt,endAt FROM intervals WHERE localId=? AND source='prefill'")
        .all(row.localId) as unknown as Interval[];
      return sameIntervals(saved, intervals) ? [{ localId: String(row.localId), createdAt: String(row.createdAt) }] : [];
    });
  }

  adoptCase(row: { caseNumber: string; progress: string; submittedDate: string | null },
    intervals: Interval[], names: string[], source: "user" | "platform", target?: string) {
    return this.transaction(() => {
      if (this.#db.prepare("SELECT 1 FROM cases WHERE caseNumber=?").get(row.caseNumber)) throw Error("already_managed");
      const matches = this.adoptionMatches(intervals);
      if (target ? !matches.some(m => m.localId === target) : matches.length) throw Error("selection_changed");
      const id = target ?? randomUUID();
      const now = this.now().toISOString();
      const state = source === "platform" && row.submittedDate ? "submitted" : "prepared";
      this.#db.prepare(`INSERT INTO cases(localId,category,state,caseNumber,progress,submittedDate,lastCheckedAt,createdAt)
        VALUES(?,'register',?,?,?,?,?,?) ON CONFLICT(localId) DO UPDATE SET state=excluded.state,
        caseNumber=excluded.caseNumber,progress=excluded.progress,submittedDate=excluded.submittedDate,lastCheckedAt=excluded.lastCheckedAt`)
        .run(id,state,row.caseNumber,row.progress,row.submittedDate,now,now);
      this.replaceIntervals(id, state === "submitted" ? "actual" : "prefill", intervals);
      this.#db.prepare("INSERT INTO case_adoptions VALUES(?,?,?)").run(id,source,JSON.stringify(intervals.map((i,k) => ({ ...i, name: names[k] }))));
      this.recordEvent(id,state,now);
      return id;
    });
  }

  findByNumber(caseNumber: string) {
    const row = this.#db.prepare("SELECT localId FROM cases WHERE caseNumber=?").get(caseNumber);
    return row && this.read(String(row.localId));
  }

  read(localId: string) {
    return this.transaction(() => {
      const row = this.#db.prepare("SELECT * FROM cases WHERE localId=?").get(localId) as unknown as CaseRow | undefined;
      if (!row) return undefined;
      const link = this.#db.prepare("SELECT canonicalId FROM registration_links WHERE localId=?").get(localId);
      const actualId = link ? String(link.canonicalId) : localId;
      const canonical = link ? this.#db.prepare("SELECT caseNumber, progress, submittedDate, lastCheckedAt FROM cases WHERE localId=?")
        .get(actualId) as Partial<CaseRow> : undefined;
      const intervals = this.#db.prepare(`SELECT i.institutionCode,i.startAt,i.endAt,l.snapshot FROM intervals i
        LEFT JOIN case_locations l USING(localId,source,institutionCode,startAt,endAt)
        WHERE i.localId=? AND i.source=? ORDER BY i.startAt,i.endAt,i.institutionCode`);
      const events = this.#db.prepare("SELECT occurredAt,result FROM events WHERE localId=? ORDER BY id").all(localId);
      const adoption = this.#db.prepare("SELECT source,names FROM case_adoptions WHERE localId=?").get(actualId);
      const detailSource = adoption?.source as "user" | "platform" | undefined;
      const identities = adoption ? JSON.parse(String(adoption.names)) as (Interval & {name: string})[] : undefined;
      const readIntervals = (id: string, source: string): Interval[] => intervals.all(id, source).map(row => ({
        institutionCode: String(row.institutionCode), startAt: String(row.startAt), endAt: String(row.endAt),
        ...(row.snapshot ? { location: JSON.parse(String(row.snapshot)) as LocationSnapshot } : {}),
      }));
      const prefill = readIntervals(localId, "prefill");
      const actual = readIntervals(actualId, "actual");
      const institutionNames = identities && (actual.length ? actual : prefill).map(i =>
        identities.find(a => a.institutionCode === i.institutionCode && a.startAt === i.startAt && a.endAt === i.endAt)!.name);
      return { ...row, ...canonical, detailSource, institutionNames, prefill, actual, events };
    }, "BEGIN");
  }
}


export function sameIntervals(a: Interval[], b: Interval[]) {
  const key = (i: Interval) => JSON.stringify([i.institutionCode,i.startAt,i.endAt]);
  const entries = new Map(a.map(i => [key(i), i]));
  return a.length > 0 && a.length === b.length && entries.size === a.length &&
    new Set(b.map(key)).size === b.length && b.every(i => {
      const prior = entries.get(key(i));
      return !!prior && (!prior.location || !i.location || prior.location.locationId === i.location.locationId);
    });
}
