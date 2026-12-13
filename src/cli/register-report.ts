import { pathToFileURL } from "node:url";
import { z } from "zod";
import { CaseStore } from "../records/store.js";
import { formalRegisterEnabled } from "../mcp/register-activation.js";

export const reportInput = z.strictObject({
  launchId: z.uuid(), group: z.number().int().positive(), progress: z.enum(["未送審", "審核中"]),
});

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href && formalRegisterEnabled()) {
  process.once("message", message => {
    const input = reportInput.parse(message);
    const store = new CaseStore();
    try {
      process.send?.(store.reportRegistration(input.launchId, input.group, input.progress));
    } finally {
      store.close();
    }
  });
}
