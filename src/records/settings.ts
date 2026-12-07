import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import type { Institution, InstitutionRecords, InstitutionShift } from "./institutions.js";

const text = z.string().trim().min(1).max(128).regex(/^[^\p{Cc}\p{Cf}]+$/u);
const code = z.string().trim().min(1).max(32).regex(/^[A-Za-z0-9-]+$/);
const aliases = z.array(text).max(20).transform(values => [...new Set(values)]);
const time = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
const institutionDetails = z.strictObject({
  name: text, city: text, district: text, category: z.enum(["醫事機構", "非醫事機構"]),
});
export const findInstitutionInput = z.union([
  z.strictObject({ name: text }), z.strictObject({ institutionCode: code }),
]);
export const findShiftInput = z.strictObject({ institutionCode: code, name: text });
export const institutionUpdate = z.strictObject({
  institutionCode: code, aliases, institution: institutionDetails.optional(),
});
export const shiftUpdate = z.strictObject({
  institutionCode: code, name: text, aliases, startTime: time, endTime: time,
}).refine(value => value.startTime !== value.endTime);
export const settingRequest = z.strictObject({ requestId: z.uuid() });
const grantInput = settingRequest.extend({ nonce: z.string().regex(/^[0-9a-f]{64}$/) });

type InstitutionChange = { kind: "institution"; before: Institution | null; after: Institution };
type ShiftChange = { kind: "shift"; institution: Institution; before: InstitutionShift | null; after: InstitutionShift };
type Change = InstitutionChange | ShiftChange;
type Pending = { requestId: string; change: Change; expiresAt: number };
export type SettingGrant = z.infer<typeof grantInput>;

function claimDigest(grant: SettingGrant, payload: string, expiresAt: number) {
  return createHash("sha256").update(JSON.stringify([grant, payload, expiresAt])).digest("hex");
}

function equal(a: unknown, b: unknown) {
  return JSON.stringify(a) === JSON.stringify(b);
}

export class SettingsRecords {
  constructor(private readonly db: DatabaseSync, private readonly institutions: InstitutionRecords) {}

  findInstitution(input: z.infer<typeof findInstitutionInput>) {
    if ("name" in input) return this.institutions.findInstitutions(input.name);
    const institution = this.institutions.findByCode(input.institutionCode);
    return institution ? [institution] : [];
  }

  findShift({ institutionCode, name }: z.infer<typeof findShiftInput>) {
    return this.institutions.findShifts(institutionCode, name);
  }

  proposeInstitution({ institutionCode, aliases, institution }: z.infer<typeof institutionUpdate>) {
    const current = this.institutions.findByCode(institutionCode);
    if (current && institution && !(
      current.name === institution.name && current.city === institution.city &&
      current.district === institution.district && current.category === institution.category
    )) return undefined;
    const target = current ?? institution;
    if (!target) return undefined;
    const after = {
      code: institutionCode, name: target.name, city: target.city,
      district: target.district, category: target.category, aliases,
    };
    return this.propose({ kind: "institution", before: current ?? null, after });
  }

  private canonicalShift(code: string, name: string) {
    return this.institutions.findShifts(code, name).find(shift => shift.name === name) ?? null;
  }

  proposeShift({ institutionCode, ...after }: z.infer<typeof shiftUpdate>) {
    const institution = this.institutions.findByCode(institutionCode);
    if (!institution) return undefined;
    return this.propose({ kind: "shift", institution, before: this.canonicalShift(institutionCode, after.name), after });
  }

  private propose(change: Change): Pending {
    const pending = { requestId: randomUUID(), change, expiresAt: Date.now() + 5 * 60_000 };
    this.db.prepare("INSERT INTO setting_requests (id, payload, expiresAt) VALUES (?, ?, ?)")
      .run(pending.requestId, JSON.stringify(change), pending.expiresAt);
    return pending;
  }

  claim(requestId: string) {
    const grant = { requestId, nonce: randomBytes(32).toString("hex") };
    const row = this.db.prepare("SELECT payload, expiresAt FROM setting_requests WHERE id=? AND claim IS NULL")
      .get(requestId);
    if (typeof row?.payload !== "string" || typeof row.expiresAt !== "number" || row.expiresAt <= Date.now()) return;
    const { changes } = this.db.prepare("UPDATE setting_requests SET claim=? WHERE id=? AND claim IS NULL AND payload=?")
      .run(claimDigest(grant, row.payload, row.expiresAt), requestId, row.payload);
    if (changes !== 1) return;
    return {
      grant,
      pending: { requestId, change: JSON.parse(row.payload) as Change, expiresAt: row.expiresAt },
    };
  }

  result(requestId: string) {
    const row = this.db.prepare("SELECT result FROM setting_requests WHERE id=?").get(requestId);
    return typeof row?.result === "string" ? JSON.parse(row.result) as Change : undefined;
  }

  apply(input: unknown) {
    const grant = grantInput.parse(input);
    const { requestId } = grant;
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const row = this.db.prepare("SELECT payload, claim, expiresAt FROM setting_requests WHERE id=? AND result IS NULL AND expiresAt>?")
        .get(requestId, Date.now());
      if (typeof row?.payload !== "string" || typeof row.expiresAt !== "number" ||
          row.claim !== claimDigest(grant, row.payload, row.expiresAt)) throw Error("invalid_grant");
      const change = JSON.parse(row.payload) as Change;
      if (change.kind === "institution") {
        const current = this.institutions.findByCode(change.after.code);
        if (!equal(current ?? null, change.before)) throw Error("stale_setting");
        this.institutions.saveInstitution(change.after);
      } else {
        const current = this.institutions.findByCode(change.institution.code);
        if (!equal(current, change.institution) ||
            !equal(this.canonicalShift(change.institution.code, change.after.name), change.before)) throw Error("stale_setting");
        this.institutions.saveShift(change.institution.code, change.after);
      }
      this.db.prepare("UPDATE setting_requests SET result=? WHERE id=?").run(row.payload, requestId);
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
}
