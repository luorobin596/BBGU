import type { DatabaseSync } from "node:sqlite";
import { LocationRecords, newLocation, type Location, type LocationDetails } from "./locations.js";

export interface Institution {
  code: string; name: string; aliases: string[]; city: string; district: string; category: string;
}
export interface InstitutionShift {
  name: string; aliases: string[]; startTime: string; endTime: string;
}
export type SavedLocation = Location & { aliases: string[] };

function required(value: string) {
  if (typeof value !== "string" || !value.trim()) throw Error("invalid_institution_setting");
  return value.trim();
}
function encodeAliases(aliases: string[]) {
  if (!Array.isArray(aliases)) throw Error("invalid_institution_setting");
  return JSON.stringify([...new Set(aliases.map(required))]);
}
export function locationDetails(institution: Omit<Institution, "aliases">): LocationDetails {
  if (!["醫事機構", "非醫事機構"].includes(institution.category)) throw Error("invalid_institution_setting");
  return { code: required(institution.code), name: required(institution.name), city: required(institution.city),
    district: required(institution.district), kind: institution.category === "醫事機構" ? "medical" : "other" };
}
function legacyView({ code, name, city, district, kind, aliases }: SavedLocation): Institution {
  return { code, name, city, district, category: kind === "medical" ? "醫事機構" : "非醫事機構", aliases };
}
const clockTime = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

export class InstitutionRecords {
  readonly locations: LocationRecords;
  constructor(private readonly db: DatabaseSync) { this.locations = new LocationRecords(db); }

  savedById(locationId: string): SavedLocation | undefined {
    const row = this.db.prepare("SELECT aliases FROM location_settings WHERE locationId=?").get(locationId);
    const location = row && this.locations.byId(locationId);
    return location && { ...location, aliases: JSON.parse(String(row!.aliases)) as string[] };
  }

  findLocations(query?: { name?: string; code?: string; locationId?: string }): SavedLocation[] {
    return this.locations.find(query?.code).flatMap(location => {
      if (query?.locationId && location.locationId !== query.locationId) return [];
      const saved = this.savedById(location.locationId);
      if (!saved || (query?.name && saved.name !== query.name && !saved.aliases.includes(query.name))) return [];
      return [saved];
    });
  }

  saveLocation(location: Location, aliases: string[]) {
    this.locations.put(location);
    this.locations.update(location);
    this.db.prepare(`INSERT INTO location_settings VALUES(?,?) ON CONFLICT(locationId)
      DO UPDATE SET aliases=excluded.aliases`).run(location.locationId, encodeAliases(aliases));
  }

  saveLocationShift(locationId: string, { name, aliases, startTime, endTime }: InstitutionShift) {
    if (!this.savedById(locationId) || !clockTime.test(startTime) || !clockTime.test(endTime) || startTime === endTime)
      throw Error("invalid_shift_time");
    this.db.prepare(`INSERT INTO location_shifts VALUES(?,?,?,?,?) ON CONFLICT(locationId,name)
      DO UPDATE SET aliases=excluded.aliases,startTime=excluded.startTime,endTime=excluded.endTime`)
      .run(locationId, required(name), encodeAliases(aliases), startTime, endTime);
  }

  findLocationShifts(locationId: string, name?: string): InstitutionShift[] {
    const rows = this.db.prepare(`SELECT name,aliases,startTime,endTime FROM location_shifts
      WHERE locationId=? ORDER BY name`).all(locationId) as unknown as (Omit<InstitutionShift, "aliases"> & { aliases: string })[];
    return rows.map(row => ({ ...row, aliases: JSON.parse(row.aliases) as string[] }))
      .filter(row => name === undefined || row.name === name || row.aliases.includes(name.trim()));
  }

  // Legacy callers may address a code only while it identifies a single saved location.
  saveInstitution(institution: Institution) {
    const details = locationDetails(institution);
    const matches = this.findLocations({ code: details.code });
    if (matches.length > 1) throw Error("ambiguous_location");
    const location = matches[0] ?? newLocation(details);
    this.saveLocation({ ...location, ...details }, institution.aliases);
  }
  findInstitutions(name?: string): Institution[] {
    return this.findLocations(name ? { name } : undefined).map(legacyView);
  }
  findByCode(code: string): Institution | undefined {
    const matches = this.findLocations({ code: required(code) });
    return matches.length === 1 ? legacyView(matches[0]) : undefined;
  }
  saveShift(code: string, shift: InstitutionShift) {
    const matches = this.findLocations({ code: required(code) });
    if (matches.length !== 1) throw Error("ambiguous_location");
    this.saveLocationShift(matches[0].locationId, shift);
  }
  findShifts(code: string, name?: string): InstitutionShift[] {
    const matches = this.findLocations({ code: required(code) });
    return matches.length === 1 ? this.findLocationShifts(matches[0].locationId, name) : [];
  }
}
