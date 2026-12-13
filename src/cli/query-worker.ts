import { formalRegisterEnabled } from "../mcp/register-activation.js";
import { QuerySession } from "./query-session.js";

// Only the parent MCP connection can send the next approved command.
export function serveQueryWorker(session: QuerySession) {
  let busy = false;
  let watching = false;
  const finish = () => { if (process.connected) process.disconnect(); };
  process.on("message", async message => {
    if (busy || !message || typeof message !== "object" || !("command" in message) || !("input" in message)) return;
    busy = true;
    try {
      const { command, input } = message;
      if (command === "case-query") {
        const result = await session.query(input as Parameters<QuerySession["query"]>[0]);
        if (session.reusable && !watching) {
          watching = true;
          void session.closed?.then(() => { if (!busy) finish(); });
        }
        busy = false;
        if (process.connected) process.send?.({ result, reusable: session.reusable }, () => {
          if (!session.reusable && !busy) finish();
        });
        return;
      }
      if ((command === "cancel" || command === "change" || command === "register") &&
          "requestId" in message && typeof message.requestId === "string") {
        await session.transfer(command, input, message.requestId);
      }
    } catch {
      // Never forward an exception, browser state or request payload.
    }
    finish();
  });
}

if (import.meta.main && process.send && formalRegisterEnabled()) serveQueryWorker(new QuerySession());
