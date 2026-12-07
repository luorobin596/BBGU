import { join } from "node:path";
import { openSession } from "../../dist/browser/session.js";
import { serveMcp } from "../../dist/mcp/server.js";
import { createRegistrationRunner } from "../../dist/mcp/tools/register.js";
import { CaseStore } from "../../dist/records/store.js";
import "./register-cli-preload.mjs";

const root = process.env.BBGU_TEST_DIRECTORY;
const file = join(root, "cases.sqlite");
await serveMcp(createRegistrationRunner(
  () => openSession(join(root, "mcp-session.sqlite")),
  () => new CaseStore(file),
), { file });
