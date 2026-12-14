// Route only this isolated test client to the temporary fixture. Never launch a browser.
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = new URL("../../dist/", import.meta.url);
const runtime = new URL("shared/runtime.js", root).href;
const browser = new URL("browser/session.js", root).href;
registerHooks({
  load(url, context, next) {
    if (url === runtime) return { format: "module", shortCircuit: true, source: `
      export function privatePath() { throw Error("offline"); }
      export function installedEndpoint() { return globalThis.fixtureEndpoint; }
      export function sessionAccessCheck() { throw Error("unavailable"); }
      export function claim() { throw Error("unavailable"); }
    ` };
    if (url === browser) return { format: "module", shortCircuit: true, source: `
      export class SessionInUseError extends Error {}
      export async function reserveBrowser() { throw Error("offline"); }
      export async function openSession() { throw Error("offline"); }
    ` };
    return next(url, context);
  },
});
process.once("message", async ({ directory, instance, build, mode }) => {
  globalThis.fixtureEndpoint = { directory, build, instance };
  const file = join(directory, "query.json");
  if (mode === "cli") {
    process.argv = [process.execPath, "bbgu", "case-query", "--input", file];
    await import("../../dist/cli/index.js");
  } else {
    const { callQuery } = await import("../../dist/mcp/tools/query.js");
    const server = { elicitInput: async () => ({ action: "accept" }) };
    const reply = await callQuery(server, true, JSON.parse(readFileSync(file, "utf8")), 1, new AbortController().signal);
    process.send(reply.structuredContent);
  }
});
