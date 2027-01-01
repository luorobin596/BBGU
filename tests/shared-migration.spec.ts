import { expect, test } from "@playwright/test";
import { DatabaseSync } from "node:sqlite";
import { schema } from "../src/records/schema";
import { initializeRecords } from "../src/records/migrations";
import { CaseStore } from "../src/records/store";

function legacy(file: string) {
  const db = new DatabaseSync(file);
  db.exec("PRAGMA foreign_keys=ON");
  db.exec(schema);
  db.prepare("INSERT INTO institutions VALUES(?,?,?,?,?,?)")
    .run("DEMO", "青禾東站", '["東站"]', "臺北市", "中正區", "醫事機構");
  db.prepare("INSERT INTO institution_shifts VALUES(?,?,?,?,?)")
    .run("DEMO", "A 班", '["早班"]', "08:00", "12:00");
  const addCase = db.prepare("INSERT INTO cases(localId,category,caseNumber,state,progress,createdAt) VALUES(?,'register',?,'ready_for_review','未送審','2027-01-01')");
  const addInterval = db.prepare("INSERT INTO intervals VALUES(?,'prefill','DEMO',?,?)");
  for (const [id, day] of [["a","03"],["b","04"],["unknown","05"],["ambiguous","06"]]) {
    addCase.run(id, "DEMO-" + id);
    addInterval.run(id, `2027-12-${day}T08:00`, `2027-12-${day}T09:00`);
  }
  const visit = (name: string, day: string) => ({ name, code: "DEMO", city: "臺北市", district: "中正區", kind: "medical",
    times: [{ startDate: `2027-12-${day}`, startTime: "0800", endDate: `2027-12-${day}`, endTime: "0900" }] });
  const launch = db.prepare("INSERT INTO register_launches VALUES(?,?,?,0,NULL,?)");
  const link = db.prepare("INSERT INTO register_launch_cases VALUES(?,0,?)");
  for (const [id, visits] of [["a",[visit("青禾東站", "03")]], ["b",[visit("青禾西站", "04")]],
    ["ambiguous",[visit("青禾東站", "06"), visit("青禾西站", "06")]]] as const) {
    launch.run("launch-" + id, "fingerprint", "digest", JSON.stringify({ groups: [visits] }));
    link.run("launch-" + id, id);
  }
  db.prepare("INSERT INTO setting_requests VALUES('pending','{}',9999999999999,'old-claim',NULL)").run();
  return db;
}

function contents(db: DatabaseSync) {
  const tables = ["cases", "intervals", "locations", "case_locations", "location_settings", "location_shifts", "setting_requests"];
  return Object.fromEntries(tables.map(table => [table, db.prepare(`SELECT * FROM ${table} ORDER BY 1,2`).all()]));
}

test("direct and staged SQLite upgrades retain only supported evidence and are repeatable", async ({}, info) => {
  const direct = legacy(info.outputPath("direct.sqlite"));
  const staged = legacy(info.outputPath("staged.sqlite"));
  try {
    initializeRecords(direct);
    initializeRecords(staged, 1);
    expect(staged.prepare("PRAGMA user_version").get()?.user_version).toBe(1);
    expect(staged.prepare("SELECT count(*) AS n FROM case_locations").get()?.n).toBe(2);
    initializeRecords(staged);
    const expected = contents(direct);
    expect(contents(staged)).toEqual(expected);
    initializeRecords(staged);
    expect(contents(staged)).toEqual(expected);
    expect(staged.prepare("SELECT expiresAt FROM setting_requests WHERE id='pending'").get()?.expiresAt).toBe(0);
    expect(staged.prepare("SELECT localId FROM case_locations ORDER BY localId").all().map(r => r.localId)).toEqual(["a", "b"]);
    expect(staged.prepare("SELECT count(*) AS n FROM location_settings").get()?.n).toBe(1);
    expect(staged.prepare("SELECT name,startTime,endTime,aliases FROM location_shifts").get())
      .toMatchObject({ name: "A 班", startTime: "08:00", endTime: "12:00", aliases: '["早班"]' });
    // An old connection lacks the connection-local writer function.
    const old = new DatabaseSync(info.outputPath("staged.sqlite"));
    try {
      expect(() => old.exec("UPDATE cases SET progress='已核准' WHERE localId='a'")).toThrow(/bbgu_write_v2/);
      expect(() => old.exec("UPDATE institution_shifts SET endTime='13:00'")).toThrow(/bbgu_write_v2/);
      expect(() => old.exec("UPDATE setting_requests SET expiresAt=1")).toThrow(/bbgu_write_v2/);
      expect(() => old.exec("UPDATE location_shifts SET endTime='13:00'")).toThrow(/bbgu_write_v2/);
    } finally { old.close(); }
  } finally { direct.close(); staged.close(); }
  const reopened = new CaseStore(info.outputPath("staged.sqlite"));
  try {
    expect(reopened.read("a")!.prefill[0].location).toMatchObject({ name: "青禾東站", source: "legacy" });
    expect(reopened.read("b")!.prefill[0].location).toMatchObject({ name: "青禾西站", source: "legacy" });
    expect(reopened.read("unknown")!.prefill[0].location).toBeUndefined();
    expect(reopened.read("ambiguous")!.prefill[0].location).toBeUndefined();
    expect(reopened.findSavedLocations()).toMatchObject([{ name: "青禾東站", aliases: ["東站"] }]);
    expect(reopened.settings.claim("pending")).toBeUndefined();
  } finally { reopened.close(); }
});

test("both migration transactions roll back and can be rerun", async ({}, info) => {
  const db = legacy(info.outputPath("rollback.sqlite"));
  try {
    // A conflicting temporary table interrupts the first migration after its first DDL.
    db.exec("CREATE TABLE case_locations (placeholder TEXT)");
    expect(() => initializeRecords(db)).toThrow();
    expect(db.prepare("PRAGMA user_version").get()?.user_version).toBe(0);
    expect(db.prepare("SELECT name FROM sqlite_master WHERE name='locations'").get()).toBeUndefined();
    db.exec("DROP TABLE case_locations");
    initializeRecords(db, 1);
    db.exec("CREATE TRIGGER interrupt_settings BEFORE UPDATE ON setting_requests BEGIN SELECT RAISE(ABORT,'test interruption'); END");
    expect(() => initializeRecords(db)).toThrow("test interruption");
    expect(db.prepare("PRAGMA user_version").get()?.user_version).toBe(1);
    expect(db.prepare("SELECT name FROM sqlite_master WHERE name='location_settings'").get()).toBeUndefined();
    expect(db.prepare("SELECT expiresAt FROM setting_requests WHERE id='pending'").get()?.expiresAt).toBe(9999999999999);
    db.exec("DROP TRIGGER interrupt_settings");
    initializeRecords(db);
    expect(db.prepare("PRAGMA user_version").get()?.user_version).toBe(2);
    expect(db.prepare("SELECT count(*) AS n FROM cases").get()?.n).toBe(4);
    expect(db.prepare("SELECT count(*) AS n FROM location_shifts").get()?.n).toBe(1);
  } finally { db.close(); }
});
