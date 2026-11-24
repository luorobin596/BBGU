import { parseArgs } from "node:util";

try {
  parseArgs({ options: { help: { type: "boolean", short: "h" } } });
  console.log("BBGU\nUsage: node dist/cli/index.js [--help]");
} catch {
  console.error("Usage: node dist/cli/index.js [--help]");
  process.exitCode = 2;
}
