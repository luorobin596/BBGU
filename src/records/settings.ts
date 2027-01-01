import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { InstitutionRecords, locationDetails, type SavedLocation, type InstitutionShift } from "./institutions.js";
import { distinctLocationEvidence, newLocation, sameLocationDetails } from "./locations.js";

const text = z.string().trim().min(1).max(128).regex(/^[^\p{Cc}\p{Cf}]+$/u);
const code = z.string().trim().min(1).max(32).regex(/^[A-Za-z0-9-]+$/);
const aliases = z.array(text).max(20).transform(values => [...new Set(values)]);
const time = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
const institutionDetails = z.strictObject({
  name: text, city: text, district: text, category: z.enum(["醫事機構", "非醫事機構"]),
  address: text.optional(), optionKey: text.optional(),
});
export const findInstitutionInput = z.union([
  z.strictObject({ name: text }), z.strictObject({ institutionCode: code }), z.strictObject({ locationId: z.uuid() }),
]);
const selector = { institutionCode: code.optional(), locationId: z.uuid().optional() };
export const findShiftInput = z.strictObject({ ...selector, name: text })
  .refine(value => !!value.institutionCode || !!value.locationId);
export const institutionUpdate = z.strictObject({
  ...selector, operation: z.enum(["add", "update"]).optional(), aliases, institution: institutionDetails.optional(),
}).refine(value => !!value.institutionCode || !!value.locationId);
export const shiftUpdate = z.strictObject({
  ...selector, name: text, aliases, startTime: time, endTime: time,
}).refine(value => (!!value.institutionCode || !!value.locationId) && value.startTime !== value.endTime);
export const settingRequest = z.strictObject({ requestId: z.uuid() });
const grantInput = settingRequest.extend({ nonce: z.string().regex(/^[0-9a-f]{64}$/) });

type InstitutionChange = { kind: "institution"; operation: "add" | "update"; before: SavedLocation | null;
  after: SavedLocation; selector: { institutionCode?: string; locationId?: string } };
type ShiftChange = { kind: "shift"; institution: SavedLocation; before: InstitutionShift | null; after: InstitutionShift;
  selector: { institutionCode?: string; locationId?: string } };
export type SettingChange = InstitutionChange | ShiftChange;
type Change = SettingChange;
type Pending = { requestId: string; change: Change; expiresAt: number };
export type SettingGrant = z.infer<typeof grantInput>;

function claimDigest(grant: SettingGrant, payload: string, expiresAt: number) {
  return createHash("sha256").update(JSON.stringify([grant, payload, expiresAt])).digest("hex");
}
function equal(a: unknown, b: unknown) { return JSON.stringify(a) === JSON.stringify(b); }

export function settingSummary(change: SettingChange) {
  const location = change.kind === "institution" ? change.after : change.institution;
  const describe = (value: SavedLocation | InstitutionShift | null) => {
    if (!value) return "尚無";
    if ("locationId" in value) return [value.name, value.code, value.city, value.district,
      value.address, value.kind === "medical" ? "醫事機構" : "非醫事機構",
      "別名 " + (value.aliases.join("、") || "無")].filter(Boolean).join(" / ");
    return `${value.name} ${value.startTime}–${value.endTime} / 別名 ${value.aliases.join("、") || "無"}`;
  };
  return [change.kind === "institution" ? (change.operation === "add" ? "新增地點" : "修改地點") : "設定班別",
    `地點 ${location.name} (${location.code}) / ${location.city} ${location.district} / ${location.address ?? "地址未提供"} / ${location.locationId}`,
    "原值 " + describe(change.before), "新值 " + describe(change.after)].join("\n");
}

export class SettingsRecords {
  constructor(private readonly db: DatabaseSync, private readonly institutions: InstitutionRecords) {}

  findInstitution(input: z.infer<typeof findInstitutionInput>) {
    return this.institutions.findLocations("name" in input ? { name: input.name } :
      "locationId" in input ? { locationId: input.locationId } : { code: input.institutionCode });
  }

  private selected(input: { institutionCode?: string; locationId?: string }) {
    if (!input.institutionCode && !input.locationId) return [];
    return this.institutions.findLocations({ code: input.institutionCode, locationId: input.locationId });
  }

  findShift(input: z.infer<typeof findShiftInput>) {
    const locations = this.selected(input);
    return { locations, shifts: locations.length === 1
      ? this.institutions.findLocationShifts(locations[0].locationId, input.name) : [] };
  }

  proposeInstitution(input: z.infer<typeof institutionUpdate>) {
    const { institutionCode, locationId, operation, aliases, institution } = input;
    const selection = { institutionCode, locationId };
    const matches = this.selected(selection);
    if (operation === "add") {
      const selected = locationId ? this.institutions.locations.byId(locationId) : undefined;
      if (!institutionCode || !institution || (locationId && (!selected || selected.code !== institutionCode))) return;
      const details = { ...locationDetails({ code: institutionCode, ...institution }),
        ...(institution.address ? { address: institution.address } : {}),
        ...(institution.optionKey ? { optionKey: institution.optionKey } : {}) };
      const existing = this.institutions.locations.find(institutionCode);
      const exact = existing.filter(l => sameLocationDetails(l, details));
      if (exact.length > 1 || (locationId && (exact.length !== 1 || exact[0].locationId !== locationId))) return;
      const identity = exact[0];
      if ((identity && this.institutions.savedById(identity.locationId)) ||
          existing.some(l => l.locationId !== identity?.locationId && !distinctLocationEvidence(l, details))) return;
      return this.propose({ kind: "institution", operation: "add", before: null,
        after: { ...(identity ?? newLocation(details)), aliases }, selector: selection });
    }
    if (matches.length > 1 || (locationId && !matches.length)) return;
    const current = matches[0];
    if (!current) {
      if (!institutionCode || !institution || operation === "update") return;
      // An older code-only request may create the first location only.
      if (this.institutions.locations.find(institutionCode).length) return;
      const details = { ...locationDetails({ code: institutionCode, ...institution }),
        ...(institution.address ? { address: institution.address } : {}),
        ...(institution.optionKey ? { optionKey: institution.optionKey } : {}) };
      return this.propose({ kind: "institution", operation: "add", before: null,
        after: { ...newLocation(details), aliases }, selector: selection });
    }
    if (institution && !locationId) {
      const details = { ...locationDetails({ code: current.code, ...institution }),
        ...(institution.address ? { address: institution.address } : {}),
        ...(institution.optionKey ? { optionKey: institution.optionKey } : {}) };
      if (!sameLocationDetails(current, details)) return;
    }
    const after = institution && locationId ? { ...current, ...locationDetails({ code: current.code, ...institution }),
      ...(institution.address ? { address: institution.address } : {}),
      ...(institution.optionKey ? { optionKey: institution.optionKey } : {}), aliases } : { ...current, aliases };
    if (!this.institutions.locations.canUpdate(after)) return;
    return this.propose({ kind: "institution", operation: "update", before: current, after, selector: selection });
  }

  proposeShift(input: z.infer<typeof shiftUpdate>) {
    const { institutionCode, locationId, ...after } = input;
    const selector = { institutionCode, locationId };
    const matches = this.selected(selector);
    if (matches.length !== 1) return;
    const institution = matches[0];
    return this.propose({ kind: "shift", institution, before: this.canonicalShift(institution.locationId, after.name),
      after, selector });
  }

  private canonicalShift(locationId: string, name: string) {
    return this.institutions.findLocationShifts(locationId, name).find(shift => shift.name === name) ?? null;
  }
  private propose(change: Change): Pending {
    const pending = { requestId: randomUUID(), change, expiresAt: Date.now() + 5 * 60_000 };
    this.db.prepare("INSERT INTO setting_requests (id,payload,expiresAt) VALUES(?,?,?)")
      .run(pending.requestId, JSON.stringify(change), pending.expiresAt);
    return pending;
  }
  claim(requestId: string) {
    const grant = { requestId, nonce: randomBytes(32).toString("hex") };
    const row = this.db.prepare("SELECT payload,expiresAt FROM setting_requests WHERE id=? AND claim IS NULL")
      .get(requestId);
    if (typeof row?.payload !== "string" || typeof row.expiresAt !== "number" || row.expiresAt <= Date.now()) return;
    const { changes } = this.db.prepare("UPDATE setting_requests SET claim=? WHERE id=? AND claim IS NULL AND payload=?")
      .run(claimDigest(grant, row.payload, row.expiresAt), requestId, row.payload);
    if (changes !== 1) return;
    return { grant, pending: { requestId, change: JSON.parse(row.payload) as Change, expiresAt: row.expiresAt } };
  }
  result(requestId: string) {
    const row = this.db.prepare("SELECT result FROM setting_requests WHERE id=?").get(requestId);
    return typeof row?.result === "string" ? JSON.parse(row.result) as Change : undefined;
  }
  apply(input: unknown) {
    const grant = grantInput.parse(input);
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const row = this.db.prepare("SELECT payload,claim,expiresAt FROM setting_requests WHERE id=? AND result IS NULL AND expiresAt>?")
        .get(grant.requestId, Date.now());
      if (typeof row?.payload !== "string" || typeof row.expiresAt !== "number" ||
          row.claim !== claimDigest(grant, row.payload, row.expiresAt)) throw Error("invalid_grant");
      const change = JSON.parse(row.payload) as Change;
      if (change.kind === "institution") {
        if (change.operation === "add") {
          const existing = this.institutions.locations.find(change.after.code);
          const identity = existing.find(l => l.locationId === change.after.locationId);
          if ((identity && (!sameLocationDetails(identity, change.after) || this.institutions.savedById(identity.locationId))) ||
              existing.some(l => l.locationId !== identity?.locationId &&
                (sameLocationDetails(l, change.after) || !distinctLocationEvidence(l, change.after))) ||
              (change.selector.locationId && change.selector.locationId !== identity?.locationId) ||
              change.selector.institutionCode !== change.after.code) throw Error("stale_setting");
        } else {
          const current = this.selected(change.selector);
          if (current.length !== 1 || !equal(current[0], change.before) ||
              current[0].locationId !== change.after.locationId || current[0].code !== change.after.code ||
              !this.institutions.locations.canUpdate(change.after)) throw Error("stale_setting");
        }
        this.institutions.saveLocation(change.after, change.after.aliases);
      } else if (change.kind === "shift") {
        const current = this.selected(change.selector);
        if (current.length !== 1 || !equal(current[0], change.institution) ||
            !equal(this.canonicalShift(change.institution.locationId, change.after.name), change.before)) throw Error("stale_setting");
        this.institutions.saveLocationShift(change.institution.locationId, change.after);
      } else throw Error("invalid_grant");
      this.db.prepare("UPDATE setting_requests SET result=? WHERE id=?").run(row.payload, grant.requestId);
      this.db.exec("COMMIT");
    } catch (error) { this.db.exec("ROLLBACK"); throw error; }
  }
}
