import { DiagnosticShifts, initializeDiagnosticFixture } from "../records/diagnostic-shifts.js";

async function readGrant() {
  let data = "";
  process.stdin.setEncoding("utf8");
  for await (const chunk of process.stdin) {
    data += chunk;
    if (data.length > 256) throw Error("invalid_grant");
  }
  return JSON.parse(data) as unknown;
}

try {
  const [command, root, ...extra] = process.argv.slice(2);
  if (!root || extra.length) throw Error("invalid_command");
  if (command === "--init") {
    initializeDiagnosticFixture(root);
  } else if (command === "--apply") {
    const grant = await readGrant();
    const store = new DiagnosticShifts(root);
    try {
      store.apply(grant);
    } finally {
      store.close();
    }
  } else {
    throw Error("invalid_command");
  }
} catch {
  process.stderr.write("BBGU_DIAGNOSTIC_WRITE_REJECTED\n");
  process.exitCode = 1;
}
