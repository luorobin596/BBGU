import { busyMessage } from "../shared/busy.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";

export function toolResult(reply: Record<string, unknown>, isError = false): CallToolResult {
  if (reply.status === "session_busy") reply = { ...reply, message: busyMessage };
  return { content: [{ type: "text", text: JSON.stringify(reply) }], structuredContent: reply, isError };
}
