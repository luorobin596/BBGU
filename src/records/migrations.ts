import type { DatabaseSync } from "node:sqlite";
import { distinctLocationEvidence, legacyLocationId, LocationRecords, sameLocationDetails,
  type Location, type LocationDetails, type LocationSnapshot } from "./locations.js";
import { schema } from "./schema.js";

export const schemaVersion = 2;

const caseLocations = `
  CREATE TABLE locations (
    locationId TEXT PRIMARY KEY, code TEXT NOT NULL, name TEXT NOT NULL,
    city TEXT NOT NULL, district TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('medical','other')),
    address TEXT, optionKey TEXT
  ) STRICT;
  CREATE INDEX locations_by_code ON locations(code);
  CREATE TABLE case_locations (
    localId TEXT NOT NULL, source TEXT NOT NULL, institutionCode TEXT NOT NULL,
    startAt TEXT NOT NULL, endAt TEXT NOT NULL,
    locationId TEXT NOT NULL REFERENCES locations(locationId), snapshot TEXT NOT NULL,
    PRIMARY KEY(localId,source,institutionCode,startAt,endAt),
    FOREIGN KEY(localId,source,institutionCode,startAt,endAt)
      REFERENCES intervals(localId,source,institutionCode,startAt,endAt) ON DELETE CASCADE
  ) STRICT;`;

const locationSettings = `
  CREATE TABLE location_settings (
    locationId TEXT PRIMARY KEY REFERENCES locations(locationId), aliases TEXT NOT NULL
  ) STRICT;
  CREATE TABLE location_shifts (
    locationId TEXT NOT NULL REFERENCES location_settings(locationId), name TEXT NOT NULL,
    aliases TEXT NOT NULL, startTime TEXT NOT NULL, endTime TEXT NOT NULL,
    PRIMARY KEY(locationId,name)
  ) STRICT;`;

function transaction(db: DatabaseSync, fn: () => void) {
  db.exec("BEGIN IMMEDIATE");
  try { fn(); db.exec("COMMIT"); }
  catch (error) { db.exec("ROLLBACK"); throw error; }
}

function guard(db: DatabaseSync, tables: string[]) {
  // Older applications do not register this connection-local function.
  for (const table of tables) {
    for (const action of ["INSERT", "UPDATE", "DELETE"]) db.exec(`CREATE TRIGGER IF NOT EXISTS guard_${table}_${action}
      BEFORE ${action} ON ${table} BEGIN SELECT CASE WHEN bbgu_write_v2() != 1
      THEN RAISE(ABORT,'unsupported_schema_writer') END; END`);
  }
}

function legacyDetails(row: Record<string, unknown>): LocationDetails | undefined {
  const { code, name, city, district, category } = row;
  if (![code, name, city, district].every(v => typeof v === "string" && v.trim()) ||
      !["醫事機構", "非醫事機構"].includes(String(category))) return;
  return { code: String(code), name: String(name), city: String(city), district: String(district),
    kind: category === "醫事機構" ? "medical" : "other" };
}

function migrateCases(db: DatabaseSync) {
  db.exec(caseLocations);
  const locations = new LocationRecords(db);
  for (const row of db.prepare("SELECT * FROM institutions").all()) {
    const details = legacyDetails(row);
    if (details) locations.put({ locationId: legacyLocationId(details.code), ...details });
  }
  // Only a unique, complete launch input can establish a historical location.
  const rows = db.prepare(`SELECT i.*, r.input, l.groupIndex FROM intervals i
    JOIN register_launch_cases l ON l.caseId=i.localId JOIN register_launches r ON r.localId=l.launchId
    WHERE r.input IS NOT NULL`).all();
  const insert = db.prepare("INSERT INTO case_locations VALUES(?,?,?,?,?,?,?)");
  for (const row of rows) {
    let group: unknown;
    try { group = JSON.parse(String(row.input)).groups[Number(row.groupIndex)]; } catch { continue; }
    if (!Array.isArray(group)) continue;
    const matching = group.filter(v => v && (!v.code || v.code === row.institutionCode) && Array.isArray(v.times) &&
      v.times.some((t: Record<string, string>) => t.startDate + "T" + t.startTime === String(row.startAt).replace(":", "") &&
        t.endDate + "T" + t.endTime === String(row.endAt).replace(":", "")));
    if (matching.length !== 1) continue;
    const v = matching[0];
    if (![v.name, v.city, v.district].every(s => typeof s === "string" && s.trim()) || !["medical", "other"].includes(v.kind)) continue;
    const details: LocationDetails = { code: String(row.institutionCode), name: v.name, city: v.city, district: v.district, kind: v.kind,
      ...(typeof v.address === "string" && v.address ? { address: v.address } : {}),
      ...(typeof v.optionKey === "string" && v.optionKey ? { optionKey: v.optionKey } : {}) };
    const candidates = locations.find(details.code);
    const exact = candidates.filter(c => sameLocationDetails(c, details));
    if (exact.length > 1 || (!exact.length && candidates.some(c => !distinctLocationEvidence(c, details)))) continue;
    const location: Location = exact[0] ?? { locationId: legacyLocationId(JSON.stringify(details)), ...details };
    locations.put(location);
    const snapshot: LocationSnapshot = { ...location, source: "legacy" };
    insert.run(String(row.localId), String(row.source), details.code, String(row.startAt), String(row.endAt),
      location.locationId, JSON.stringify(snapshot));
  }
  guard(db, ["cases", "intervals", "events", "case_adoptions", "registration_links", "institutions",
    "institution_shifts", "setting_requests", "register_launches", "register_launch_cases", "removal_requests",
    "withdrawal_handoffs", "draft_handoffs", "removal_reasons", "register_launch_stops", "locations", "case_locations"]);
}

function migrateSettings(db: DatabaseSync) {
  db.exec(locationSettings);
  const locations = new LocationRecords(db);
  const save = db.prepare("INSERT INTO location_settings VALUES(?,?)");
  const shift = db.prepare("INSERT INTO location_shifts VALUES(?,?,?,?,?)");
  for (const row of db.prepare("SELECT * FROM institutions ORDER BY code").all()) {
    const details = legacyDetails(row);
    const id = legacyLocationId(String(row.code));
    if (!details || !locations.byId(id)) continue;
    save.run(id, String(row.aliases));
    for (const s of db.prepare("SELECT * FROM institution_shifts WHERE institutionCode=?").all(details.code))
      shift.run(id, String(s.name), String(s.aliases), String(s.startTime), String(s.endTime));
  }
  // A pre-migration approval cannot authorize a location-scoped write.
  db.exec("UPDATE setting_requests SET expiresAt=0 WHERE result IS NULL");
  guard(db, ["location_settings", "location_shifts"]);
}

export function initializeRecords(db: DatabaseSync, target = schemaVersion) {
  db.function("bbgu_write_v2", () => 1);
  const version = () => Number(db.prepare("PRAGMA user_version").get()?.user_version);
  if (version() > schemaVersion || target < 1 || target > schemaVersion) throw Error("unsupported_schema");
  transaction(db, () => db.exec(schema));
  if (version() < 1) transaction(db, () => { migrateCases(db); db.exec("PRAGMA user_version=1"); });
  if (target >= 2 && version() < 2) transaction(db, () => { migrateSettings(db); db.exec("PRAGMA user_version=2"); });
}
