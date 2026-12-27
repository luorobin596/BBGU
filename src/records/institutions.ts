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
}
