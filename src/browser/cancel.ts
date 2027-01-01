import type { Page } from "playwright";
import { checkPortal } from "./portal.js";
import { readCaseQueryTotal } from "./query.js";
import type { CancellationPlan } from "../workflows/cancel.js";

const emptyMessage = "您輸入的條件範圍查無資料，請重新輸入";

export async function handoffRemoval(page: Page, plan: CancellationPlan, names: readonly (string | null)[] = [], source?: string) {
  checkPortal(page);
  const table = page.getByRole("table").filter({ has: page.getByRole("columnheader", { name: "案件編號", exact: true }) });
  const row = table.getByRole("row").filter({
    has: page.getByRole("cell", { name: plan.original.caseNumber, exact: true }),
  }).filter({ has: page.getByRole("cell", { name: plan.progress, exact: true }) });
  const selected = row.locator('input[type=checkbox][id^="Grid_"][id$="__isCheck"]');
  if (await row.count() !== 1 || await selected.count() !== 1) throw Error("ambiguous_target");
  await selected.check();
  checkPortal(page);
  const verifySelection = async () => {
    if (!await selected.isChecked() ||
        await table.locator('input[type=checkbox][id^="Grid_"][id$="__isCheck"]:checked').count() !== 1)
      throw Error("ambiguous_selection");
  };
  await verifySelection();
  const summary = await page.context().newPage();
  await summary.evaluate(({ number, intervals, names, source }) => {
    document.title = "BBGU 全案時段";
    const heading = document.createElement("h2");
    heading.textContent = "請先核對全案時段，再回到平台分頁親自確認";
    document.body.style.cssText = "font: 18px/1.6 system-ui; max-width: 48rem; margin: 2rem auto; padding: 0 1rem";
    const detail = document.createElement("p");
    detail.textContent = "案件編號：" + number + "（共 " + intervals.length + " 個時段）";
    const list = document.createElement("ol");
    intervals.forEach(({ institutionCode, startAt, endAt, location }, index) => {
      const item = document.createElement("li");
      item.style.marginBottom = "1rem";
      const institution = document.createElement("strong");
      institution.textContent = (names[index]?.trim() || "機構名稱待核對") + "（" + institutionCode + "）";
      const end = startAt.slice(0, 10) === endAt.slice(0, 10) ? endAt.slice(11) : endAt.replace("T", " ");
      item.append(institution, document.createElement("br"), "支援時間：" + startAt.replace("T", " ") + " 至 " + end);
      if (location) item.append(document.createElement("br"), [location.city, location.district, location.address]
        .filter(Boolean).join(" / "));
      list.append(item);
    });
    document.body.append(heading, detail);
    if (source) {
      const provenance = document.createElement("p");
      provenance.textContent = "時段來源：" + source;
      document.body.append(provenance);
    }
    document.body.append(list);
  }, { number: plan.original.caseNumber, intervals: plan.affected, names, source });
  checkPortal(page);
  await verifySelection();
  if (plan.action === "delete") {
    await page.getByRole("button", { name: "整批刪除", exact: true }).click();
    await page.getByText("確定要刪除勾選的支援資料？", { exact: true }).waitFor();
  } else {
    await row.getByRole("link", { name: "申請撤案", exact: true }).click();
  }
  checkPortal(page);
}

// Only the user can confirm. A popup must originate from this case's results page.
export async function waitForRemoval(page: Page) {
  const deadline = Date.now() + 600_000;
  while (!page.isClosed() && Date.now() < deadline) {
    for (const candidate of page.context().pages()) {
      if (candidate !== page && await candidate.opener() !== page) continue;
      if (candidate.url() === "about:blank") continue;
      checkPortal(candidate);
      if (await candidate.getByText(emptyMessage).isVisible() && await readCaseQueryTotal(candidate) === 0)
        return true;
    }
    await page.waitForTimeout(400);
  }
  return false;
}
