import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { InstitutionRecords, type Institution, type InstitutionShift } from "./institutions.js";
import { schema } from "./schema.js";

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

function defaultFile() {
  const base = process.platform === "win32"
    ? process.env.LOCALAPPDATA || join(homedir(), "AppData", "Local")
    : process.platform === "darwin" ? join(homedir(), "Library", "Application Support")
    : process.env.XDG_DATA_HOME || join(homedir(), ".local", "share");
  return join(base, "BBGU", "records", "cases.sqlite");
}

export class CaseStore {
  readonly #db: DatabaseSync;
  readonly #institutions: InstitutionRecords;

  constructor(file = defaultFile(), private readonly now = () => new Date()) {
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    this.#db = new DatabaseSync(file);
    this.#institutions = new InstitutionRecords(this.#db);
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
    const localId = randomUUID();
    const at = this.now().toISOString();
    return this.transaction(() => {
      this.#db.prepare("INSERT INTO cases(localId, category, state, createdAt) VALUES(?, ?, 'prepared', ?)")
        .run(localId, category, at);
      this.replaceIntervals(localId, "prefill", intervals);
      this.recordEvent(localId, "prepared", at);
      return localId;
    });
  }

  mark(localId: string, state: "ready_for_review" | "pending_verification") {
    this.transaction(() => {
      const row = this.#db.prepare("SELECT state FROM cases WHERE localId=?").get(localId);
      if (!row || row.state === "submitted" || (row.state === "pending_verification" && state === "ready_for_review"))
        throw Error("invalid_transition");
      if (row.state === state) return;
      this.#db.prepare("UPDATE cases SET state=? WHERE localId=?").run(state, localId);
      this.recordEvent(localId, state, this.now().toISOString());
    });
  }

  // localId is supplied only after the caller uniquely reconciles a local draft.
  syncSubmitted(data: VerifiedCase, localId?: string): string {
    if (data.progress === "未送審" || !data.actual.length || !data.progress.trim() || !/^\d{4}-\d\d-\d\d$/.test(data.submittedDate) ||
        new Date(data.submittedDate).toISOString().slice(0, 10) !== data.submittedDate) throw Error("incomplete_case");
    return this.syncPlatformCase(data, "submitted", data.actual, localId);
  }

  syncDraft(data: Pick<VerifiedCase, "caseNumber" | "category">, prefill: Interval[]) {
    return this.syncPlatformCase({ ...data, progress: "未送審", submittedDate: null }, "prepared", prefill);
  }

  private syncPlatformCase(
    data: Pick<VerifiedCase, "caseNumber" | "category" | "progress"> & { submittedDate: string | null },
    state: "prepared" | "submitted", intervals: Interval[], localId?: string,
  ): string {
    return this.transaction(() => {
      const existing = this.#db.prepare("SELECT localId, category, state FROM cases WHERE caseNumber=?").get(data.caseNumber);
      if (existing && (existing.category !== data.category || (localId && localId !== existing.localId)))
        throw Error("case_identity_conflict");
      if (existing?.state === "submitted" && state === "prepared") throw Error("stale_draft");
      const id = localId ?? (existing ? String(existing.localId) : randomUUID());
      const now = this.now();
      const at = now.toISOString();
      if (localId) {
        const draft = this.#db.prepare("SELECT category, caseNumber FROM cases WHERE localId=?").get(localId);
        if (!draft || draft.category !== data.category || (draft.caseNumber && draft.caseNumber !== data.caseNumber))
          throw Error("case_identity_conflict");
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
      const intervals = this.#db.prepare(`SELECT institutionCode,startAt,endAt FROM intervals
        WHERE localId=? AND source=? ORDER BY startAt,endAt,institutionCode`);
      const events = this.#db.prepare("SELECT occurredAt,result FROM events WHERE localId=? ORDER BY id").all(localId);
      return { ...row, prefill: intervals.all(localId, "prefill") as unknown as Interval[],
        actual: intervals.all(localId, "actual") as unknown as Interval[], events };
    }, "BEGIN");
  }
}
