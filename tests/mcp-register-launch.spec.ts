import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { ElicitRequestSchema, type ElicitResult } from "@modelcontextprotocol/sdk/types.js";
import { expect, test } from "@playwright/test";
import { CaseStore } from "../src/records/store";

const input = { groups: [[{ name: "虛構甲診所", city: "臺北市", district: "中正區", kind: "medical",
  times: [{ startDate: "2027-12-05", startTime: "1730", endDate: "2027-12-05", endTime: "2130" }] }]] };

async function start(file: string, decide: (message: string) => Promise<ElicitResult>) {
  const url = (module: string) => JSON.stringify(new URL("../dist/" + module + ".js", import.meta.url).href);
  const source = [
    "import { serveMcp } from " + url("mcp/server"),
    "import { CaseStore } from " + url("records/store"),
    "import { runRegisterLaunch } from " + url("cli/register-launch"),
    "const createStore = () => new CaseStore(process.argv[1]);",
    "await serveMcp(undefined, undefined, { createStore, confirmationTimeout: 1500, handoffTimeout: 150,",
    "  dispatch(grant) {",
    "    if (grant.input.includes('啟動失敗')) throw Error('BBGU_PRIVATE_RAW');",
    "    if (grant.input.includes('保存失敗')) return () => true;",
    "    void runRegisterLaunch(grant, createStore, async () => {",
    "      const witness = createStore();",
    "      try {",
    "        if (witness.registerLaunches.receipt(grant.localId).status !== 'accepted') {",
    "          process.stderr.write('Unexpected browser before write');",
    "        }",
    "      } finally { witness.close(); }",
    "      throw Error('offline browser');",
    "    }).catch(() => {});",
    "    return () => false;",
    "  }",
    "});",
  ].join("\n");
  const client = new Client({ name: "register-launch-test", version: "1.0.0" }, {
    capabilities: { elicitation: { form: {} } },
  });
  client.setRequestHandler(ElicitRequestSchema, ({ params }) => decide(params.message));
  const transport = new StdioClientTransport({
    command: process.execPath, args: ["--input-type=module", "-e", source, file], stderr: "pipe",
  });
  let stderr = "";
  transport.stderr?.on("data", chunk => { stderr += chunk; });
  await client.connect(transport);
  return { client, stderr: () => stderr, call: async (name: string, args: Record<string, unknown>) => {
    const reply = await client.callTool({ name: "bbgu_register_" + name, arguments: args });
    expect(JSON.stringify(reply)).not.toMatch(/BBGU_PRIVATE_RAW|nonce|records.sqlite/);
    expect(JSON.stringify(reply.content).includes("你有成功送出申請了嗎？")).toBe(reply.structuredContent?.status === "accepted");
    return reply.structuredContent!;
  } };
}

test("the desktop launch binds both forms and returns a durable idempotent handoff", async ({}, info) => {
  const file = info.outputPath("records.sqlite");
  const localId = randomUUID();
  const messages: string[] = [];
  const sdk = await start(file, async message => {
    messages.push(message);
    const witness = new CaseStore(file);
    try {
      expect(witness.registerLaunches.receipt(localId).status).toBe("no_committed_result");
    } finally {
      witness.close();
    }
    return { action: "accept", content: {} };
  });
  try {
    expect(await sdk.call("launch", { ...input, localId })).toEqual({ status: "accepted", localId });
    const db = new DatabaseSync(file, { readOnly: true });
    try {
      expect(db.prepare("SELECT step, code FROM register_launch_stops WHERE localId=?").get(localId)).toEqual({
        step: "chrome_launch", code: "browser_unavailable",
      });
    } finally {
      db.close();
    }
    expect(messages).toHaveLength(2);
    expect(messages[0]).toContain("核准啟動正式站網頁自動化");
    expect(messages[1]).toContain("核准保存本次登錄申請至本機");
    expect(messages[0].split("\n").slice(1)).toEqual(messages[1].split("\n").slice(1));
    expect(messages[1]).toMatch(/虛構甲診所.*1730.*2130/s);
    expect(await sdk.call("launch", { ...input, localId })).toEqual({ status: "accepted", localId });
    expect(await sdk.call("launch", { ...input, localId, groups: [[{ ...input.groups[0][0], name: "另一診所" }]] }))
      .toEqual({ status: "request_mismatch" });
    expect(await sdk.call("launch", { ...input, localId, confirmed: true })).toEqual({ status: "invalid_input" });
    expect(messages).toHaveLength(2);
    expect(sdk.stderr()).toBe("");
  } finally {
    await sdk.client.close();
  }
  const reopened = await start(file, async () => { throw Error("unexpected form"); });
  try {
    expect(await reopened.call("launch_receipt", { localId })).toEqual({ status: "accepted", localId });
  } finally {
    await reopened.client.close();
  }
});

test("decline, timeout, failed spawn and failed persistence do not confirm a launch", async ({}, info) => {
  let scenario = "";
  let prompts = 0;
  const sdk = await start(info.outputPath("records.sqlite"), async () => {
    prompts++;
    if (scenario === "decline" && prompts === 2) return { action: "decline" };
    if (scenario === "timeout") return new Promise(() => {});
    return { action: "accept", content: {} };
  });
  try {
    for (const [name, status] of [
      ["decline", "declined"], ["timeout", "confirmation_timeout"], ["啟動失敗", "launch_failed"], ["保存失敗", "handoff_failed"],
    ]) {
      scenario = name;
      prompts = 0;
      const localId = randomUUID();
      const args = { localId, groups: [[{ ...input.groups[0][0], name }]] };
      expect(await sdk.call("launch", args)).toMatchObject({ status, localId });
      expect(await sdk.call("launch_receipt", { localId })).toMatchObject({ status: "no_committed_result" });
      expect(await sdk.call("launch", args)).toMatchObject({ status: "request_closed" });
    }
    expect(sdk.stderr()).toBe("");
  } finally {
    await sdk.client.close();
  }
});

test("preview failures record the first stage without page content", async ({}, info) => {
  const file = info.outputPath("preview-stops.sqlite");
  const store = new CaseStore(file);
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    for (const [stage, expected] of [["核對預覽確認提示", "preview_confirmation"],
      ["確認已到達人工預覽", "preview_arrival"], ["other", "registration"]]) {
      const id = randomUUID();
      store.registerLaunches.begin(id, "demo", Date.now() + 60000);
      store.registerLaunches.recordWorkflowStop(id, stage);
      store.registerLaunches.recordWorkflowStop(id);
      expect(db.prepare("SELECT step, code FROM register_launch_stops WHERE localId=?").get(id))
        .toEqual({ step: expected, code: "workflow_stopped" });
    }
  } finally { db.close(); store.close(); }
});
