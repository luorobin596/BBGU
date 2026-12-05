import { createHash, randomBytes, randomUUID } from "node:crypto";
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readSync, writeFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";

const fixtureId = 0x42424744;
const lifetime = 5 * 60_000;
const maxRequestBytes = 512;
const time = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
const revision = z.number().int().min(0);
export const requestId = z.uuid();
export const institutionInput = z.strictObject({ institutionCode: z.literal("DEMO-001") });
export const shiftInput = institutionInput.extend({ start: time, end: time }).refine(value => value.start < value.end);
const shift = institutionInput.extend({ start: time, end: time, revision });
const proposal = shift.extend({
  requestId, previousStart: time, previousEnd: time, expiresAt: z.number().int().positive(),
});
const grant = z.strictObject({ requestId, nonce: z.string().regex(/^[a-f0-9]{64}$/) });
export type DiagnosticGrant = z.infer<typeof grant>;

function digest(data: string | Buffer) {
  return createHash("sha256").update(data).digest("hex");
}

function databasePath(root: string) {
  if (!isAbsolute(root)) throw Error("invalid_fixture");
  return join(root, "fixture.sqlite");
}

export function initializeDiagnosticFixture(root: string) {
  const path = databasePath(root);
  mkdirSync(root, { mode: 0o700 });
  mkdirSync(join(root, "inbox"), { mode: 0o700 });
  closeSync(openSync(path, "wx", 0o600));
  const db = new DatabaseSync(path);
  try {
    db.exec(`
      PRAGMA application_id = ${fixtureId};
      CREATE TABLE shift (
        institutionCode TEXT PRIMARY KEY, start TEXT NOT NULL, end TEXT NOT NULL,
        revision INTEGER NOT NULL, marker TEXT NOT NULL
      ) STRICT;
      CREATE TABLE request (
        id TEXT PRIMARY KEY, digest TEXT NOT NULL, claim TEXT,
        appliedStart TEXT, appliedEnd TEXT, appliedRevision INTEGER
      ) STRICT;
      INSERT INTO shift VALUES ('DEMO-001', '09:00', '12:00', 0, 'BBGU_SYNTHETIC_SQLITE_MARKER');
    `);
  } finally {
    db.close();
  }
}

export class DiagnosticShifts {
  private readonly db: DatabaseSync;

  constructor(private readonly root: string, readOnly = false) {
    const path = databasePath(root);
    if (!lstatSync(path).isFile()) throw Error("invalid_fixture");
    this.db = new DatabaseSync(path, { readOnly });
    try {
      this.db.exec("PRAGMA busy_timeout = 3000");
      if (this.db.prepare("PRAGMA application_id").get()?.application_id !== fixtureId) throw Error("invalid_fixture");
    } catch (error) {
      this.db.close();
      throw error;
    }
  }

  close() {
    this.db.close();
  }

  read() {
    return shift.parse(this.db.prepare("SELECT institutionCode, start, end, revision FROM shift WHERE institutionCode = ?")
      .get("DEMO-001"));
  }

  private inbox(id: string) {
    return join(this.root, "inbox", `${requestId.parse(id)}.json`);
  }

  propose(target: z.infer<typeof shiftInput>) {
    const current = this.read();
    const pending = proposal.parse({
      ...target, requestId: randomUUID(), previousStart: current.start, previousEnd: current.end,
      revision: current.revision, expiresAt: Date.now() + lifetime,
    });
    const text = JSON.stringify(pending);
    writeFileSync(this.inbox(pending.requestId), text, { flag: "wx", mode: 0o600 });
    this.db.prepare("INSERT INTO request (id, digest) VALUES (?, ?)").run(pending.requestId, digest(text));
    return pending;
  }

  claim(id: string): DiagnosticGrant | undefined {
    const nonce = randomBytes(32).toString("hex");
    // Claim before opening the form. The marker survives disconnects, timeouts and process restarts.
    const { changes } = this.db.prepare("UPDATE request SET claim = ? WHERE id = ? AND claim IS NULL").run(digest(nonce), id);
    return changes === 1 ? { requestId: id, nonce } : undefined;
  }

  pending(id: string) {
    const expected = this.db.prepare("SELECT digest FROM request WHERE id = ?").get(id)?.digest;
    if (typeof expected !== "string") throw Error("request_mismatch");
    const path = this.inbox(id);
    const before = lstatSync(path);
    if (!before.isFile() || before.size > maxRequestBytes) throw Error("request_mismatch");
    const handle = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    try {
      const current = fstatSync(handle);
      if (!current.isFile() || current.dev !== before.dev || current.ino !== before.ino) throw Error("request_mismatch");
      const buffer = Buffer.alloc(maxRequestBytes + 1);
      const count = readSync(handle, buffer);
      const data = buffer.subarray(0, count);
      if (count !== current.size || count > maxRequestBytes || digest(data) !== expected) throw Error("request_mismatch");
      const pending = proposal.parse(JSON.parse(data.toString("utf8")));
      if (pending.requestId !== id || pending.expiresAt <= Date.now()) throw Error("request_mismatch");
      return pending;
    } finally {
      closeSync(handle);
    }
  }

  result(id: string) {
    const result = this.db.prepare(`
      SELECT appliedStart AS start, appliedEnd AS end, appliedRevision AS revision
      FROM request WHERE id = ? AND appliedRevision IS NOT NULL
    `).get(id);
    return result ? { requestId: id, ...shift.parse({ ...result, institutionCode: "DEMO-001" }) } : undefined;
  }

  apply(input: unknown) {
    const { requestId: id, nonce } = grant.parse(input);
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const record = this.db.prepare("SELECT appliedRevision FROM request WHERE id = ? AND claim = ?").get(id, digest(nonce));
      if (!record || record.appliedRevision !== null) throw Error("invalid_grant");
      const pending = this.pending(id);
      const updated = this.db.prepare(`
        UPDATE shift SET start = ?, end = ?, revision = revision + 1
        WHERE institutionCode = ? AND start = ? AND end = ? AND revision = ?
      `).run(pending.start, pending.end, pending.institutionCode, pending.previousStart, pending.previousEnd, pending.revision);
      if (updated.changes !== 1) throw Error("stale_shift");
      this.db.prepare("UPDATE request SET appliedStart = ?, appliedEnd = ?, appliedRevision = ? WHERE id = ?")
        .run(pending.start, pending.end, pending.revision + 1, id);
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
}
