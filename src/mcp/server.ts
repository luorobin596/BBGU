import { pathToFileURL } from "node:url";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema, type CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { registerTool, registrationInput, type createRegistrationRunner, type RegisterReply } from "./tools/register.js";

type RegistrationRunner = ReturnType<typeof createRegistrationRunner>;

function toolResult(reply: RegisterReply, isError = false): CallToolResult {
  return { content: [{ type: "text", text: JSON.stringify(reply) }], structuredContent: reply, isError };
}

export async function serveMcp(register?: RegistrationRunner) {
  const server = new Server({ name: "bbgu-local", version: "0.1.0" }, { capabilities: { tools: {} } });
  server.onerror = () => process.stderr.write("BBGU_MCP_PROTOCOL_ERROR\n");
  server.onclose = () => { void register?.close(); };
  server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: [registerTool] }));
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    if (params.name !== registerTool.name) return toolResult({ status: "invalid_input" }, true);
    let command: ReturnType<typeof registrationInput>;
    try {
      command = registrationInput(params.arguments);
    } catch {
      return toolResult({ status: "invalid_input" }, true);
    }
    // The distributed stdio entry stays closed to site operations until its host is accepted.
    if (!register) return toolResult({ status: "host_unverified" }, true);
    try {
      const reply = await register.prepare(command);
      return toolResult(reply, reply.status === "failed");
    } catch {
      return toolResult({ status: "failed" }, true);
    }
  });
  await server.connect(new StdioServerTransport());
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await serveMcp();
  } catch {
    process.stderr.write("BBGU_MCP_START_FAILED\n");
    process.exitCode = 1;
  }
}
