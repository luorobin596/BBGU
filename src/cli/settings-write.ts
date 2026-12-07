import { isAbsolute } from "node:path";
import { CaseStore } from "../records/store.js";

try {
  const [file, ...extra] = process.argv.slice(2);
  if (!file || !isAbsolute(file) || extra.length) throw Error("invalid_command");
  let input = "";
  process.stdin.setEncoding("utf8");
  for await (const chunk of process.stdin) {
    input += chunk;
    if (input.length > 256) throw Error("invalid_grant");
  }
  const store = new CaseStore(file);
  try {
    store.settings.apply(JSON.parse(input));
  } finally {
    store.close();
  }
} catch {
  process.stderr.write("BBGU_SETTINGS_WRITE_REJECTED\n");
  process.exitCode = 1;
}
