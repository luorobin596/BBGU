import type { DatabaseSync } from "node:sqlite";

export interface Institution {
  code: string;
  name: string;
  aliases: string[];
  city: string;
  district: string;
  category: string;
}

export interface InstitutionShift {
  name: string;
  aliases: string[];
  startTime: string;
  endTime: string;
}

type Stored<T> = Omit<T, "aliases"> & { aliases: string };

function required(value: string) {
  if (typeof value !== "string" || !value.trim()) throw Error("invalid_institution_setting");
  return value.trim();
}

function encodeAliases(aliases: string[]) {
  if (!Array.isArray(aliases)) throw Error("invalid_institution_setting");
  return JSON.stringify([...new Set(aliases.map(required))]);
}

const taipeiDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Taipei", dateStyle: "short" });
const clockTime = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

export class InstitutionRecords {
  constructor(private readonly db: DatabaseSync) {}

  saveInstitution({ code, name, aliases, city, district, category }: Institution) {
    this.db.prepare(`INSERT INTO institutions(code, name, aliases, city, district, category) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(code) DO UPDATE SET name=excluded.name, aliases=excluded.aliases,
      city=excluded.city, district=excluded.district, category=excluded.category`)
      .run(required(code), required(name), encodeAliases(aliases), required(city), required(district), required(category));
  }

  findInstitutions(name?: string): Institution[] {
    const rows = this.db.prepare("SELECT code, name, aliases, city, district, category FROM institutions ORDER BY code")
      .all() as unknown as Stored<Institution>[];
    const match = name?.trim();
    return rows.map(row => ({ ...row, aliases: JSON.parse(row.aliases) as string[] }))
      .filter(row => match === undefined || row.name === match || row.aliases.includes(match));
  }

  findByCode(code: string): Institution | undefined {
    const row = this.db.prepare("SELECT code, name, aliases, city, district, category FROM institutions WHERE code=?")
      .get(required(code)) as
      Stored<Institution> | undefined;
    return row && { ...row, aliases: JSON.parse(row.aliases) as string[] };
  }

  saveShift(code: string, { name, aliases, startTime, endTime }: InstitutionShift) {
    if (!clockTime.test(startTime) || !clockTime.test(endTime) || startTime === endTime)
      throw Error("invalid_shift_time");
    this.db.prepare(`INSERT INTO institution_shifts(institutionCode, name, aliases, startTime, endTime)
      VALUES (?, ?, ?, ?, ?) ON CONFLICT(institutionCode, name) DO UPDATE
      SET aliases=excluded.aliases, startTime=excluded.startTime, endTime=excluded.endTime`)
      .run(required(code), required(name), encodeAliases(aliases), startTime, endTime);
  }

  findShifts(code: string, name?: string): InstitutionShift[] {
    const rows = this.db.prepare(`SELECT name, aliases, startTime, endTime FROM institution_shifts
      WHERE institutionCode=? ORDER BY name`).all(required(code)) as unknown as Stored<InstitutionShift>[];
    const match = name?.trim();
    return rows.map(row => ({ ...row, aliases: JSON.parse(row.aliases) as string[] }))
      .filter(row => match === undefined || row.name === match || row.aliases.includes(match));
  }

  qualifyBySupportDays(now: Date) {
    // Expand actual intervals into Taiwan calendar days. An interval ending at midnight
    // contributes only to the days on which support time elapsed.
    this.db.prepare(`
      WITH RECURSIVE
      window(firstDay) AS (SELECT date(?, '-59 days')),
      support(institutionCode, day, lastDay) AS (
        SELECT i.institutionCode, max(date(i.startAt), firstDay),
          date(datetime(i.endAt, '-1 minute'))
        FROM intervals i JOIN cases c USING(localId) CROSS JOIN window
        WHERE c.category='register' AND c.state='submitted' AND i.source='actual'
          AND i.endAt > firstDay || 'T00:00'
          AND NOT EXISTS (SELECT 1 FROM frequent_institutions f WHERE f.institutionCode=i.institutionCode)
        UNION
        SELECT institutionCode, date(day, '+1 day'), lastDay FROM support WHERE day < lastDay
      ),
      distinct_days AS (SELECT DISTINCT institutionCode, day FROM support),
      groups AS (
        SELECT institutionCode, day, lead(day, 4) OVER (PARTITION BY institutionCode ORDER BY day) AS fifthDay
        FROM distinct_days
      )
      INSERT INTO frequent_institutions(institutionCode)
      SELECT DISTINCT institutionCode FROM groups WHERE fifthDay <= date(day, '+59 days')
      ON CONFLICT(institutionCode) DO NOTHING`).run(taipeiDay.format(now));
  }

  // The caller has verified the platform's latest two successful submissions, newest first.
  recordVerifiedLatestRegistrations(latest: string, previous: string) {
    const registration = this.db.prepare(`SELECT localId, submittedDate FROM cases
      WHERE caseNumber=? AND category='register' AND state='submitted'`);
    const first = registration.get(latest);
    const second = registration.get(previous);
    if (typeof first?.localId !== "string" || typeof second?.localId !== "string" ||
        latest === previous || typeof first.submittedDate !== "string" ||
        typeof second.submittedDate !== "string" || first.submittedDate < second.submittedDate ||
        this.db.prepare(`SELECT 1 FROM cases WHERE category='register' AND state='submitted' AND
          (submittedDate > ? OR (submittedDate > ? AND submittedDate < ?)) LIMIT 1`)
          .get(first.submittedDate, second.submittedDate, first.submittedDate))
      throw Error("invalid_verified_registration_order");

    this.db.prepare(`INSERT INTO frequent_institutions(institutionCode)
      SELECT institutionCode FROM intervals WHERE localId=? AND source='actual'
      INTERSECT
      SELECT institutionCode FROM intervals WHERE localId=? AND source='actual'
      ON CONFLICT(institutionCode) DO NOTHING`).run(first.localId, second.localId);
  }

  listFrequentCodes() {
    return this.db.prepare("SELECT institutionCode FROM frequent_institutions ORDER BY institutionCode")
      .all().map(row => String(row.institutionCode));
  }
}
