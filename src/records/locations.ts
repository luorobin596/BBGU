import { createHash, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

export type LocationKind = "medical" | "other";
export type LocationDetails = {
  code: string; name: string; city: string; district: string; kind: LocationKind;
  address?: string; optionKey?: string;
};
export type Location = LocationDetails & { locationId: string };
export type LocationSnapshot = Location & { source: "user" | "platform" | "legacy" };

export function legacyLocationId(code: string) {
  const hex = createHash("sha256").update("bbgu-legacy-location\0" + code).digest("hex").slice(0, 32).split("");
  hex[12] = "5";
  hex[16] = ((parseInt(hex[16], 16) & 3) | 8).toString(16);
  const value = hex.join("");
  return `${value.slice(0, 8)}-${value.slice(8, 12)}-${value.slice(12, 16)}-${value.slice(16, 20)}-${value.slice(20)}`;
}

export function newLocation(details: LocationDetails): Location {
  return { locationId: randomUUID(), ...details };
}

// Formatting differences alone cannot establish another location.
export function comparableName(value: string) {
  return value.normalize("NFKC").toLocaleLowerCase("zh-TW").replace(/[\p{P}\p{Z}\s]/gu, "");
}

export function sameLocationDetails(a: LocationDetails, b: LocationDetails) {
  return a.code === b.code && a.name === b.name && a.city === b.city && a.district === b.district &&
    a.kind === b.kind && a.address === b.address && a.optionKey === b.optionKey;
}

export function distinctLocationEvidence(a: LocationDetails, b: LocationDetails) {
  if (a.code !== b.code || a.kind !== b.kind) return false;
  if (a.optionKey && b.optionKey) {
    if (a.optionKey === b.optionKey) return false;
    if (a.name === b.name) return true;
  }
  if (a.name === b.name) return !!a.address && !!b.address && a.address !== b.address &&
    (a.city !== b.city || a.district !== b.district || a.address !== b.address);
  const first = comparableName(a.name), second = comparableName(b.name);
  if ((first === second || first.includes(second) || second.includes(first)) &&
      ((a.address && b.address && a.address !== b.address) || (a.optionKey && b.optionKey && a.optionKey !== b.optionKey))) return true;
  if (first === second || first.includes(second) || second.includes(first)) return false;
  return true;
}

type Row = { locationId: string; code: string; name: string; city: string; district: string;
  kind: LocationKind; address: string | null; optionKey: string | null };

function decode(row: Row): Location {
  const { address, optionKey, ...location } = row;
  return { ...location, ...(address ? { address } : {}), ...(optionKey ? { optionKey } : {}) };
}

export class LocationRecords {
  constructor(private readonly db: DatabaseSync) {}

  find(code?: string): Location[] {
    const rows = this.db.prepare(`SELECT * FROM locations ${code ? "WHERE code=?" : ""} ORDER BY code,name,locationId`)
      .all(...(code ? [code] : [])) as unknown as Row[];
    return rows.map(decode);
  }

  byId(id: string): Location | undefined {
    const row = this.db.prepare("SELECT * FROM locations WHERE locationId=?").get(id) as Row | undefined;
    return row && decode(row);
  }

  put(location: Location) {
    const old = this.byId(location.locationId);
    if (old && old.code !== location.code) throw Error("location_identity_conflict");
    if (old) return;
    const candidates = this.find(location.code);
    if (candidates.some(candidate => sameLocationDetails(candidate, location) || !distinctLocationEvidence(candidate, location)))
      throw Error("location_identity_conflict");
    this.db.prepare("INSERT INTO locations VALUES(?,?,?,?,?,?,?,?)").run(location.locationId, location.code,
      location.name, location.city, location.district, location.kind, location.address ?? null, location.optionKey ?? null);
  }

  update(location: Location) {
    const old = this.byId(location.locationId);
    if (!old || old.code !== location.code) throw Error("location_identity_conflict");
    if (!this.canUpdate(location)) throw Error("location_identity_conflict");
    this.db.prepare("UPDATE locations SET name=?,city=?,district=?,kind=?,address=?,optionKey=? WHERE locationId=?")
      .run(location.name, location.city, location.district, location.kind, location.address ?? null,
        location.optionKey ?? null, location.locationId);
  }

  canUpdate(location: Location) {
    const old = this.byId(location.locationId);
    if (!old || old.code !== location.code) return false;
    return sameLocationDetails(old, location) || this.find(location.code).every(other =>
      other.locationId === location.locationId || distinctLocationEvidence(other, location));
  }
}
