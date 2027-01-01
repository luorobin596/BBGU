import { pathToFileURL } from "node:url";
import { openSession, SessionInUseError } from "../browser/session.js";
import { formalRegisterEnabled } from "../mcp/register-activation.js";
import { CaseStore } from "../records/store.js";
import { runRegisterCommand } from "../workflows/register-command.js";
import { checkKnownInstitutions } from "../workflows/institution-resolution.js";
import { registrationDetails, parseRegistration } from "../workflows/register.js";
import { launchGrantInput, maxLaunchInputBytes, parseLaunchInput } from "../workflows/register-launch-input.js";

export async function runRegisterLaunch(value: unknown, createStore = () => new CaseStore(),
  open = openSession, reviewTimeout?: number, navigate?: Parameters<typeof runRegisterCommand>[7]) {
  const grant = launchGrantInput.parse(value);
  const command = parseLaunchInput(JSON.parse(grant.input));
  if (command.localId !== undefined || command.snapshot !== grant.input) throw Error("invalid_launch_snapshot");
  const store = createStore();
  try {
    checkKnownInstitutions(store, command.groups.flat());
    registrationDetails(parseRegistration({ groups: command.groups }), store);
    if (!store.registerLaunches.accept(grant)) return;
    let session: Awaited<ReturnType<typeof openSession>>;
    try {
      session = await open();
    } catch (error) {
      store.registerLaunches.recordStop(grant.localId, "chrome_launch",
        error instanceof SessionInUseError ? "session_in_use" : "browser_unavailable");
      return;
    }
    const stopped = (_error?: unknown, stage?: string) => store.registerLaunches.recordWorkflowStop(grant.localId, stage);
    try {
      await runRegisterCommand(session.context, store, { input: command.groups },
        () => {}, stopped, () => {},
        { localId: grant.localId, reviewTimeout }, navigate);
    } catch {
      stopped();
    } finally {
      // The preview belongs to the user even after the workflow stops.
      await session.closed;
    }
  } finally {
    store.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.length !== 2 || !formalRegisterEnabled()) throw Error("invalid_launch_command");
    let input = "";
    process.stdin.setEncoding("utf8");
    for await (const chunk of process.stdin) {
      input += chunk;
      if (Buffer.byteLength(input) > maxLaunchInputBytes * 2 + 512) throw Error("invalid_launch_grant");
    }
    await runRegisterLaunch(JSON.parse(input));
  } catch {
    process.stderr.write("BBGU_REGISTER_LAUNCH_STOPPED\n");
    process.exitCode = 1;
  }
}
