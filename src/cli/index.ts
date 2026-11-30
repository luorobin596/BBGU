import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { openSession, ProfileInUseError } from "../browser/session.js";
import { openSection, sections, type Section } from "../browser/portal.js";
import { prepareRegister, validateVisits, type Visit } from "../browser/register.js";

const usage = "BBGU\nUsage: bbgu session\n       bbgu portal <register|change|cancel|case-query>\n       bbgu register --input <confirmed-visits.json>";
async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { help: { type: "boolean", short: "h" }, input: { type: "string" } },
  });
  if (!positionals.length || values.help) {
    console.log(usage);
    return;
  }
  let section: Section | undefined;
  let visits: Visit[] | undefined;
  if (positionals.length === 2 && positionals[0] === "portal" && Object.hasOwn(sections, positionals[1]) && !values.input) {
    section = positionals[1] as Section;
  } else if (positionals.length === 1 && positionals[0] === "register" && values.input) {
    section = "register";
    const input: Visit[] = JSON.parse(await readFile(values.input, "utf8"));
    validateVisits(input);
    visits = input;
  } else if (positionals.length !== 1 || positionals[0] !== "session" || values.input) {
    throw Error("usage");
  }

  const context = await openSession();
  const closed = context.waitForEvent("close", { timeout: 0 }).catch(() => {});
  const page = context.pages()[0] ?? await context.newPage();
  page.setDefaultTimeout(15_000);
  try {
    if (section) await openSection(page, section);
    else await page.goto("about:blank");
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
  } else if (error instanceof ProfileInUseError) {
    console.error("專用 Chrome Profile 已被使用。");
    process.exitCode = 1;
  } else {
    console.error("無法啟動工作流，請檢查輸入、Chrome 工作階段及除錯設定。");
    process.exitCode = 1;
  }
});
