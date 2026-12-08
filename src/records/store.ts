import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { InstitutionRecords, type Institution, type InstitutionShift } from "./institutions.js";
import { schema } from "./schema.js";
import { SettingsRecords } from "./settings.js";
import { RegisterLaunchRecords } from "./register-launches.js";

export type Category = "register" | "change" | "cancel";
type State = "prepared" | "ready_for_review" | "pending_verification" | "submitted";

// Local Taiwan wall times, YYYY-MM-DDTHH:mm.
export interface Interval {
  institutionCode: string;
  startAt: string;
  endAt: string;
}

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
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    this.#db = new DatabaseSync(file);
    this.#institutions = new InstitutionRecords(this.#db);
    this.settings = new SettingsRecords(this.#db, this.#institutions);
    this.registerLaunches = new RegisterLaunchRecords(this.#db);
    try {
      this.#db.exec("PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;");
      this.transaction(() => this.#db.exec(schema));
    } catch (error) {
      this.close();
      throw error;
    }
  }

  close() { this.#db.close(); }

  saveInstitution(institution: Institution) { this.#institutions.saveInstitution(institution); }
  findInstitutions(name?: string) { return this.#institutions.findInstitutions(name); }

  saveInstitutionShift(code: string, shift: InstitutionShift) { this.#institutions.saveShift(code, shift); }
  findInstitutionShifts(code: string, name?: string) { return this.#institutions.findShifts(code, name); }

  // Only call with the two platform-verified latest successful Register submissions.
  recordVerifiedLatestRegistrations(latest: string, previous: string) {
    this.transaction(() => this.#institutions.recordVerifiedLatestRegistrations(latest, previous));
  }

  listFrequentInstitutionCodes() {
    return this.transaction(() => {
      this.#institutions.qualifyBySupportDays(this.now());
      return this.#institutions.listFrequentCodes();
    });
  }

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
    this.#db.prepare("DELETE FROM intervals WHERE localId=? AND source=?").run(localId, source);
    const insert = this.#db.prepare(`INSERT INTO intervals VALUES(?, ?, ?, ?, ?)
      ON CONFLICT(localId, source, institutionCode, startAt, endAt) DO NOTHING`);
    for (const interval of intervals) {
      for (const value of [interval.startAt, interval.endAt]) {
        if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(value) ||
            new Date(value + ":00Z").toISOString().slice(0, 16) !== value) throw Error("invalid_interval");
      }
      insert.run(localId, source, interval.institutionCode, interval.startAt, interval.endAt);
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
      WHERE c.category='register' AND i.source='prefill' AND i.institutionCode=?
      AND i.startAt < ? AND i.endAt > ?
      AND (c.state <> 'submitted' AND c.caseNumber IS NULL OR c.state='submitted' AND EXISTS (
        SELECT 1 FROM events e WHERE e.localId=c.localId AND e.result='submitted' AND e.id > ?))`);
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
      this.replaceIntervals(id, state === "submitted" ? "actual" : "prefill", intervals);
      this.recordEvent(id, state, at);
      if (state === "submitted" && data.category === "register") this.#institutions.qualifyBySupportDays(now);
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
      const intervals = this.#db.prepare(`SELECT institutionCode,startAt,endAt FROM intervals
        WHERE localId=? AND source=? ORDER BY startAt,endAt,institutionCode`);
      const events = this.#db.prepare("SELECT occurredAt,result FROM events WHERE localId=? ORDER BY id").all(localId);
      return { ...row, ...canonical, prefill: intervals.all(localId, "prefill") as unknown as Interval[],
        actual: intervals.all(actualId, "actual") as unknown as Interval[], events };
    }, "BEGIN");
  }
}
