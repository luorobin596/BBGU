import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { chromium } from "playwright";
import { openSection, sections, type Section } from "../browser/portal.js";
import { prepareRegister, validateVisits, type Visit } from "../browser/register.js";

const usage = "BBGU\nUsage: bbgu portal <register|change|cancel|case-query>\n       bbgu register --input <confirmed-visits.json>";
async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { help: { type: "boolean", short: "h" }, input: { type: "string" } },
  });
  if (!positionals.length || values.help) {
    console.log(usage);
    return;
  }
  let section: Section;
  let visits: Visit[] | undefined;
  if (positionals.length === 2 && positionals[0] === "portal" && Object.hasOwn(sections, positionals[1]) && !values.input) {
    section = positionals[1] as Section;
  } else if (positionals.length === 1 && positionals[0] === "register" && values.input) {
    section = "register";
    const input: Visit[] = JSON.parse(await readFile(values.input, "utf8"));
    validateVisits(input);
    visits = input;
  } else {
    throw Error("usage");
  }

  if (process.env.DEBUG || process.env.PWDEBUG) throw Error("debug_enabled");
  const context = await chromium.launchPersistentContext(join(homedir(), ".bbgu", "chrome-profile"), {
    channel: "chrome", headless: false,
  });
  const closed = context.waitForEvent("close", { timeout: 0 }).catch(() => {});
  const page = context.pages()[0] ?? await context.newPage();
  page.setDefaultTimeout(15_000);
  try {
    await openSection(page, section);
    if (visits) console.log(await prepareRegister(page, visits));
  } catch {
    console.error("流程已停止，請在專用 Chrome 核對目前畫面。");
    process.exitCode = 1;
  }
  await closed;
}

main().catch((error: unknown) => {
  if (error instanceof Error && error.message === "usage") {
    console.error(usage);
    process.exitCode = 2;
  } else {
    console.error("無法啟動工作流，請檢查輸入、Chrome 工作階段及除錯設定。");
    process.exitCode = 1;
  }
});
