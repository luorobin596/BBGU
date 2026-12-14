import { expect, test } from "@playwright/test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { CallToolRequestSchema, ElicitRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { callQuery } from "../src/mcp/tools/query";
import { createFixture, demoQuery, readFixture } from "../src/shared/acceptance";

test("offline MCP expires an unanswered approval after 55 seconds without dispatch", async ({}, info) => {
  test.setTimeout(85_000);
  const dir = info.outputPath("fixture");
  createFixture(dir, "one");
  const fixture = readFixture(dir, "one");
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = new Server({ name: "fixture", version: "1" }, { capabilities: { tools: {} } });
  const client = new Client({ name: "fixture", version: "1" }, { capabilities: { elicitation: { form: {} } } });
  let prompts = 0, dispatches = 0;
  let promptId: string | number | undefined;
  let cancelledId: string | number | undefined;
  // Observe what BBGU sends. Clients may keep a prompt open after cancellation.
  const send = serverTransport.send.bind(serverTransport);
  serverTransport.send = (message, options) => {
    if ("method" in message && message.method === "elicitation/create" && "id" in message)
      promptId = message.id;
    if ("method" in message && message.method === "notifications/cancelled")
      cancelledId = message.params?.requestId as string | number;
    return send(message, options);
  };
  const lateAnswer = Promise.withResolvers<void>();
  client.setRequestHandler(ElicitRequestSchema, async () => {
    prompts++;
    await lateAnswer.promise;
    return { action: "accept" as const, content: {} };
  });
  server.setRequestHandler(CallToolRequestSchema, ({ params }, { requestId, signal }) =>
    callQuery(server, true, params.arguments, requestId, signal, fixture, async () => {
      dispatches++;
      return { status: "session_busy" };
    }));
  try {
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    const start = performance.now();
    const result = await client.callTool({ name: "bbgu_case_query", arguments: demoQuery },
      undefined, { timeout: 75_000 });
    const elapsed = performance.now() - start;
    expect(result.structuredContent).toEqual({ status: "failed", stage: "查詢授權", reason: "未取得核准" });
    expect(promptId).toBeDefined();
    expect(cancelledId).toBe(promptId);
    expect({ prompts, dispatches }).toEqual({ prompts: 1, dispatches: 0 });
    lateAnswer.resolve();
    await new Promise(resolve => setImmediate(resolve));
    expect(dispatches).toBe(0);
    expect(elapsed).toBeGreaterThanOrEqual(54_900);
    expect(elapsed).toBeLessThan(60_000);
  } finally {
    lateAnswer.resolve();
    await client.close();
    await server.close();
  }
});
