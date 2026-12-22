import { expect, test } from "@playwright/test";
import { handoffRemoval } from "../src/browser/cancel";
import { portalHome } from "../src/browser/portal";
import { cancellationPlan } from "../src/workflows/cancel";

test("review lists each institution and readable times before personal confirmation", async ({ page, context }) => {
  await context.route("**/*", route => route.fulfill({ contentType: "text/html; charset=utf-8", body: `
    <table><tr><th>案件編號</th></tr>
    <tr><td>DEMO</td><td>未送審</td><td><input type="checkbox" id="Grid_0__isCheck"></td></tr></table>
    <button onclick="document.querySelector('dialog').showModal()">整批刪除</button>
    <dialog>確定要刪除勾選的支援資料？</dialog>` }));
  await page.goto(portalHome);
  const plan = cancellationPlan({ caseNumber: "DEMO", progress: "未送審", localId: "local", intervals: [
    { institutionCode: "A", startAt: "2027-01-01T08:00", endAt: "2027-01-01T12:00" },
    { institutionCode: "B", startAt: "2027-01-01T22:00", endAt: "2027-01-02T02:00" },
    { institutionCode: "C", startAt: "2027-01-03T08:00", endAt: "2027-01-03T09:00" },
  ] })!;
  await handoffRemoval(page, plan, ["甲診所", "乙醫院", null]);
  const summary = context.pages()[1];
  await expect(summary.getByText("案件編號：DEMO（共 3 個時段）")).toBeVisible();
  const items = summary.getByRole("listitem");
  await expect(items).toHaveCount(3);
  expect(await items.allInnerTexts()).toEqual([
    "甲診所（A）\n支援時間：2027-01-01 08:00 至 12:00",
    "乙醫院（B）\n支援時間：2027-01-01 22:00 至 2027-01-02 02:00",
    "機構名稱待核對（C）\n支援時間：2027-01-03 08:00 至 09:00",
  ]);
  await expect(page.getByRole("dialog")).toBeVisible();
});
