import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";

export function toolResult(reply: Record<string, unknown>, isError = false): CallToolResult {
  return { content: [{ type: "text", text: JSON.stringify(reply) }], structuredContent: reply, isError };
}
