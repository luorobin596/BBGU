import { queryConnection } from "./query-connection.js";
import { removalTools, callRemoval } from "./tools/removal.js";
import { reportTool, callReport } from "./tools/register-report.js";
import { realpathSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { queryTool, callQuery } from "./tools/query.js";
import { toolResult } from "./tool-result.js";
import {
  institutionLookupInput, institutionLookupTool, registerTool, registrationInput, type createRegistrationRunner,
} from "./tools/register.js";
import { callSettings, isSettingsTool, settingsTools, type SettingsOptions } from "./tools/settings.js";
import { callRegisterLaunch, registerLaunchReceiptTool, registerLaunchTool, type RegisterLaunchOptions } from "./tools/register-launch.js";
import { formalRegisterEnabled } from "./register-activation.js";
import { CaseStore, defaultCaseFile } from "../records/store.js";

type RegistrationRunner = ReturnType<typeof createRegistrationRunner>;

export async function serveMcp(register?: RegistrationRunner, settings?: SettingsOptions, launch?: RegisterLaunchOptions, queryEnabled = false) {
  const server = new Server({ name: "bbgu-local", version: "0.1.1" }, { capabilities: { tools: {} } });
  server.onerror = () => process.stderr.write("BBGU_MCP_PROTOCOL_ERROR\n");
  server.onclose = () => { queryConnection(server).close(); void register?.close(); };
  const registrationTools = launch ? [registerLaunchTool, registerLaunchReceiptTool]
    : [registerTool, institutionLookupTool, registerLaunchTool, registerLaunchReceiptTool];
  server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: [...registrationTools, ...removalTools, reportTool, queryTool, ...settingsTools] }));
  server.setRequestHandler(CallToolRequestSchema, async ({ params }, { requestId, signal }) => {
    if (removalTools.some(tool => tool.name === params.name))
      return callRemoval(server, queryEnabled, params.name, params.arguments, requestId, signal);
    if (params.name === reportTool.name) return callReport(server, queryEnabled, params.arguments, requestId, signal);
    if (params.name === queryTool.name) return callQuery(server, queryEnabled, params.arguments, requestId, signal);
    if (params.name === registerLaunchTool.name || params.name === registerLaunchReceiptTool.name) {
      return callRegisterLaunch(server, launch, params.name, params.arguments, requestId, signal);
    }
    if (isSettingsTool(params.name)) return callSettings(server, settings, params.name, params.arguments, requestId, signal);
    if (params.name === institutionLookupTool.name) {
      const input = institutionLookupInput.safeParse(params.arguments);
      if (!input.success) return toolResult({ status: "invalid_input" }, true);
      if (!register) return toolResult({ status: "host_unverified" }, true);
      return toolResult(await register.lookup(input.data));
    }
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

const isMain = import.meta.main ?? (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href);
if (isMain) {
  try {
    if (formalRegisterEnabled()) {
      const cli = fileURLToPath(new URL("../cli/index.js", import.meta.url));
      await serveMcp(undefined, { file: defaultCaseFile() }, { createStore: () => new CaseStore() }, realpathSync(cli) === cli);
    } else {
      await serveMcp();
    }
  } catch {
    process.stderr.write("BBGU_MCP_START_FAILED\n");
    process.exitCode = 1;
  }
}
