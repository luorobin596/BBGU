import { writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { CaseStore } from "../src/records/store";
import { executeQuery } from "../src/workflows/query-command";
import { queryEvidence, localQueryHistory } from "../src/workflows/query-evidence";
import { progressScope } from "../src/workflows/manual-deletion";
import { shifts } from "./register-fixture";
import { QuerySession } from "../src/cli/query-session";
import { queryConnection } from "../src/mcp/query-connection";
import { callQuery } from "../src/mcp/tools/query";
import type { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { spawnSync } from "node:child_process";

const query = { category: "register", caseNumber: "DEMO-101", intent: "status", forceRefresh: true } as const;
const empty = { total: 0, cases: [] };
const hit = { total: 1, cases: [{ caseNumber: query.caseNumber, progress: "未送審", rocSubmittedDate: null }] };
const noDetails = async () => [];

test("exact-case evidence distinguishes full absence, limited scope and incomplete lists", async ({}, info) => {
  const store = new CaseStore(info.outputPath("cases.sqlite"));
  try {
    const full = await executeQuery(store, query, async () => empty, noDetails);
    expect(full).toMatchObject({ evidence: { outcome: "not_found", caseOnly: true, checkedProgress: progressScope, matchCount: 0, listComplete: true } });
    expect(queryEvidence.safeParse("evidence" in full && full.evidence).success).toBe(true);
    const limited = await executeQuery(store, { ...query, progress: ["未送審"] }, async () => empty, noDetails);
    expect(limited).toMatchObject({ evidence: { outcome: "not_found_in_scope", checkedProgress: ["未送審"] } });
    const partial = await executeQuery(store, query, async q => q.progress[0] === "退回" ? { total: 2, cases: [] } : empty, noDetails);
    expect(partial).toMatchObject({ incompleteList: true, evidence: { outcome: "incomplete", listComplete: false, checkedProgress: progressScope.slice(0, 4) } });
    const filtered = await executeQuery(store, { ...query, dates: { from: "2026-12-03", to: "2026-12-03" } }, async () => empty, noDetails);
    expect(filtered).toMatchObject({ evidence: { outcome: "not_found_in_scope", caseOnly: false } });
    const found = await executeQuery(store, query, async q => q.progress[0] === "未送審" ? hit : empty, noDetails);
    expect(found).toMatchObject({ evidence: { outcome: "found", matchCount: 1 }, missingDetails: 1 });
  } finally { store.close(); }
});

test("conflict preserves local data and case-linked operation history", async ({}, info) => {
  const store = new CaseStore(info.outputPath("cases.sqlite"));
  try {
    const localId = store.prepare("register", [shifts[0]]);
    store.recordPreview(localId, query.caseNumber);
    store.reportPreview(localId, "未送審");
    const requestId = randomUUID();
    store.beginRemoval(requestId);
    store.bindDraftHandoff(requestId, "cancel", localId, query.caseNumber);
    store.updateRemoval(requestId, "pending_verification");
    const before = store.read(localId);
    const conflict = await executeQuery(store, query, async q => q.progress[0] === "未送審" ?
      { total: 1, cases: [{ ...hit.cases[0], rocSubmittedDate: "1151213" }] } : empty, noDetails);
    expect(conflict).toMatchObject({ evidence: { outcome: "conflict", matchCount: 1 },
      localHistory: { progress: "未送審", operations: [{ requestId, operation: "cancel", status: "pending_verification" }] } });
    expect(localQueryHistory.safeParse("localHistory" in conflict && conflict.localHistory).success).toBe(true);
    expect(store.read(localId)).toEqual(before);
  } finally { store.close(); }
});

test("a deleted local case found on the portal is a conflict without opening details", async ({}, info) => {
  const store = new CaseStore(info.outputPath("cases.sqlite"));
  try {
    const localId = store.prepare("register", [shifts[0]]);
    store.recordPreview(localId, query.caseNumber);
    store.reportPreview(localId, "未送審");
    const requestId = randomUUID();
    store.beginRemoval(requestId);
    store.bindDraftHandoff(requestId, "cancel", localId, query.caseNumber);
    store.updateRemoval(requestId, "pending_verification");
    store.recordManualDeletion(store.deletionCandidate(localId, query.caseNumber)!);
    const before = store.read(localId);
    const result = await executeQuery(store, query, async q => q.progress[0] === "未送審" ? hit : empty,
      async () => { throw Error("unexpected detail read"); });
    expect(result).toMatchObject({ evidence: { outcome: "conflict", matchCount: 1 },
      localHistory: { progress: "已刪除", operations: [{ requestId, operation: "cancel", status: "deleted" }] } });
    expect(store.read(localId)).toEqual(before);
  } finally { store.close(); }
});


async function interfaces(result: object, home: string) {
  const server = { elicitInput: async () => ({ action: "accept" }) } as unknown as Server;
  queryConnection(server).query = async () => result;
  const reply = await callQuery(server, true, query, 1, new AbortController().signal);
  const preload = 'import {QuerySession} from ' + JSON.stringify(new URL("../dist/cli/query-session.js", import.meta.url).href)
    + '; QuerySession.prototype.query = async () => (' + JSON.stringify(result) + ');';
  writeFileSync(home + "/input.json", JSON.stringify(query));
  const cli = spawnSync(process.execPath, ["--import", "data:text/javascript," + encodeURIComponent(preload),
    "dist/cli/index.js", "case-query", "--input", home + "/input.json"], { encoding: "utf8",
      env: { HOME: home, USERPROFILE: home, LOCALAPPDATA: home, XDG_DATA_HOME: home } });
  expect(cli.status, cli.stderr).toBe("stage" in result ? 1 : 0);
  for (const key of ["evidence", "localHistory"] as const) {
    if (!(key in result)) continue;
    const value = (result as Record<string, unknown>)[key];
    expect(reply.structuredContent?.[key]).toEqual(value);
    expect(cli.stdout.split("\n").filter(line => line.includes("｜{")).map(line => JSON.parse(line.slice(line.indexOf("{"))))).toContainEqual(value);
  }
  return reply.structuredContent;
}

for (const source of ["verified_operation", "manual", "rechecked"]) {
  test("terminal identity, deletion source and history survive reopening: " + source, async ({}, info) => {
    const file = info.outputPath("db");
    let store = new CaseStore(file);
    try {
      const id = store.prepare("register", [shifts[0]]);
      store.recordPreview(id, query.caseNumber);
      store.reportPreview(id, "未送審");
      const requestId = randomUUID();
      if (source !== "manual") {
        store.beginRemoval(requestId);
        store.bindDraftHandoff(requestId, "change", id, query.caseNumber);
        store.updateRemoval(requestId, "pending_verification");
      }
      const check = await executeQuery(store, query, async () => empty, noDetails);
      expect(await interfaces({ ...check, source: "portal" }, info.outputDir)).toMatchObject({
        status: "manual_deletion_check", evidence: { outcome: "not_found" }, localHistory: { progress: "未送審" },
      });
      expect(store.read(id)?.progress).toBe("未送審");
      if (source === "verified_operation") {
        store.recordRemoval(id, query.caseNumber, "未送審");
        store.updateRemoval(requestId, "registration_preview");
      } else store.recordManualDeletion(store.deletionCandidate(id, query.caseNumber)!);
      store.close();
      store = new CaseStore(file);
      const before = store.read(id);
      const never = async (): Promise<never> => { throw Error("unexpected browser"); };
      const local = await executeQuery(store, { category: "register", localId: id, localOnly: true }, never, never);
      expect(local).toMatchObject({ localHistory: { deletion: { source, recordedAt: expect.any(String) } } });
      expect(store.matchingRegistrations({ caseNumber: query.caseNumber })).toEqual([]);
      expect(await executeQuery(store, { ...query, localId: id, caseNumber: "OTHER" }, never, never)).toMatchObject({ status: "needs_confirmation" });
      const full = await executeQuery(store, { ...query, localId: id }, async () => empty, never);
      expect(await interfaces({ ...full, source: "portal" }, info.outputDir)).toMatchObject({
        evidence: { outcome: "not_found" }, localHistory: { progress: "已刪除", deletion: { source } },
      });
      if (source === "verified_operation") expect(full).toMatchObject({ localHistory: { operations: [{ status: "registration_preview" }] } });
      expect(store.read(id)).toEqual(before);
    } finally { store.close(); }
  });
}

test("failed fifth list and failed details retain only completed list evidence", async ({}, info) => {
  for (const found of [false, true]) {
    let count = 0;
    const timeout = () => { throw Object.assign(Error("private"), { name: "TimeoutError" }); };
    const session = new QuerySession({
      openSession: async () => ({ context: { pages: () => [{ setDefaultTimeout() {} }] }, closed: new Promise(() => {}) } as never),
      createPortalNavigator: () => async () => {},
      inspectQueryPage: async () => found ? hit : ++count === 5 ? timeout() : empty,
      readSupportIntervals: async () => timeout(),
      createStore: () => new CaseStore(info.outputPath("db")),
    });
    const result = await session.query(query);
    expect(await interfaces(result, info.outputDir)).toMatchObject({ status: "failed", reason: "等待逾時",
      evidence: { outcome: "incomplete", checkedProgress: progressScope.slice(0, found ? 1 : 4), matchCount: Number(found) } });
  }
  const candidate = await executeQueryWithMissingDetails(info.outputPath("db"));
  expect(await interfaces({ ...candidate, source: "portal" }, info.outputDir)).toMatchObject({
    evidence: { outcome: "found" }, missingDetails: 1 });
});

async function executeQueryWithMissingDetails(file: string) {
  const store = new CaseStore(file);
  try { return await executeQuery(store, query, async () => hit, noDetails); }
  finally { store.close(); }
}
