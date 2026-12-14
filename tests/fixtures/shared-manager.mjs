import { startManager } from "../../dist/shared/manager.js";
import { exchange } from "../../dist/shared/transport.js";

// All operations are fixtures. This process never instantiates a browser.
process.once("message", async ({ directory, instance, build, message }) => {
  const config = { directory, build, instance };
  try {
    if (message) {
      const result = await exchange(config, message);
      process.send(result, () => process.disconnect());
      return;
    }
    let actions = 0;
    let resume;
    const held = new Promise(resolve => { resume = resolve; });
    const stop = await startManager(config, () => async (request, publish) => {
      if (request.operation.command === "status") return { status: "idle" };
      if (request.operation.command === "case-query" && request.operation.input.caseNumber === "COMPARE")
        return { status: "ok", source: "portal", cases: [] };
      actions++;
      if (request.operation.command === "case-query" && request.operation.input.caseNumber === "LOST") {
        process.send("executing");
        await new Promise(resolve => setTimeout(resolve, 300));
      }
      if (request.operation.command === "cancel") {
        publish({ status: "accepted" });
        await held;
      }
      return { status: "ok", actions };
    });
    process.on("message", command => {
      if (command === "release") { resume(); process.send("released"); }
      if (command === "stop") { stop(); process.disconnect(); }
    });
    process.send("ready");
  } catch {
    process.send("unavailable", () => process.disconnect());
  }
});
