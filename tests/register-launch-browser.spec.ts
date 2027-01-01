import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { ElicitRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { expect, test } from "@playwright/test";

for (const queryResult of ["empty", "external"]) {
  test(`the independent browser preview remains editable after MCP exit and review timeout (${queryResult} query)`, async ({}, info) => {
    const root = info.outputPath("launch");
    await mkdir(root, { recursive: true });
    const browserEnv = Object.fromEntries(
      ["PLAYWRIGHT_BROWSERS_PATH", "DISPLAY", "BBGU_TEST_CHROMIUM_EXECUTABLE"].flatMap(name => {
        const value = process.env[name];
        return value ? [[name, value]] : [];
      }),
    );
    const client = new Client({ name: "register-detached-test", version: "1.0.0" }, {
      capabilities: { elicitation: { form: {} } },
    });
    client.setRequestHandler(ElicitRequestSchema, async () => ({ action: "accept", content: {} }));
    await client.connect(new StdioClientTransport({
      command: process.execPath,
      args: [fileURLToPath(new URL("./fixtures/register-launch-mcp.mjs", import.meta.url))],
      env: { BBGU_TEST_DIRECTORY: root, BBGU_TEST_QUERY_RESULT: queryResult, XDG_CONFIG_HOME: root, ...browserEnv },
    }));
    try {
      const receipt = await client.callTool({ name: "bbgu_register_launch", arguments: { groups: [[{
        name: "甲機構", code: "A", city: "臺北市", district: "中正區", kind: "medical",
        times: [{ startDate: "2027-12-05", startTime: "1730", endDate: "2027-12-05", endTime: "2130" }],
      }]] } });
      expect(receipt.structuredContent).toMatchObject({ status: "accepted" });
      await client.close();
      await expect.poll(() => {
        const db = new DatabaseSync(join(root, "cases.sqlite"), { readOnly: true });
        try {
          return db.prepare("SELECT c.state FROM register_launch_cases l JOIN cases c ON l.caseId=c.localId WHERE l.launchId=?")
            .get(String(receipt.structuredContent?.localId))?.state;
        } finally {
          db.close();
        }
      }, { timeout: 15_000 }).toBe("pending_verification");
      await writeFile(join(root, "review-when-ready"), "");
      await expect.poll(() => readFile(join(root, "reviewed"), "utf8").catch(() => ""), { timeout: 5000 })
        .toBe("跨程序人工覆核");
      await expect.poll(() => readFile(join(root, "worker-closed"), "utf8").catch(() => ""), { timeout: 5000 })
        .toBe("closed");
    } finally {
      await client.close();
      await writeFile(join(root, "review-when-ready"), "");
    }
  });
}
