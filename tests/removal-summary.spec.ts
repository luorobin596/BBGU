import { expect, test } from "@playwright/test";
import { handoffRemoval } from "../src/browser/cancel";
import { readSupportIntervals } from "../src/browser/query";
import { portalHome } from "../src/browser/portal";
import { cancellationPlan } from "../src/workflows/cancel";
import { newLocation } from "../src/records/locations";

test.beforeEach(async ({ context }) => { await context.route("**/*", route => route.abort()); });

for (const progress of ["未送審", "審核中"]) {
  test("only the target is checked before personal confirmation: " + progress, async ({ page, context }) => {
    await context.route("**/*", route => route.fulfill({ contentType: "text/html; charset=utf-8", body: `
      <table><tr><th>案件編號</th></tr>
      <tr><td>OTHER</td><td>${progress}</td><td><input type="checkbox" id="Grid_1__isCheck"></td></tr>
      <tr><td>DEMO</td><td>${progress}</td><td><input type="checkbox" id="Grid_0__isCheck"></td>
      <td><a href="#" onclick="document.querySelector('#withdraw').showModal();return false">申請撤案</a></td></tr></table>
      <button onclick="document.querySelector('dialog').showModal()">整批刪除</button>
      <dialog id="delete">確定要刪除勾選的支援資料？</dialog>
      <dialog id="withdraw">確定申請撤案？</dialog>` }));
    await page.goto(portalHome);
    const plan = cancellationPlan({ caseNumber: "DEMO", progress, localId: "local", intervals: [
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
    await expect(page.locator("#Grid_0__isCheck")).toBeChecked();
    await expect(page.locator("#Grid_1__isCheck")).not.toBeChecked();
    await expect(page.locator(progress === "審核中" ? "#withdraw" : "#delete")).toBeVisible();
  });
}

for (const progress of ["未送審", "審核中"]) {
  test("same-code removal shows all locations and their evidence: " + progress, async ({ page, context }) => {
    await context.route("**/*", route => route.fulfill({ contentType: "text/html; charset=utf-8", body: `
      <table><tr><th>案件編號</th></tr>
      <tr><td>OTHER</td><td>${progress}</td><td><input type="checkbox" id="Grid_1__isCheck"></td></tr>
      <tr><td>DEMO</td><td>${progress}</td><td><input type="checkbox" id="Grid_0__isCheck"></td>
      <td><a href="#" onclick="document.querySelector('#withdraw').showModal();return false">申請撤案</a></td></tr></table>
      <button onclick="document.querySelector('dialog').showModal()">整批刪除</button>
      <dialog id="delete">確定要刪除勾選的支援資料？</dialog><dialog id="withdraw">確定申請撤案？</dialog>` }));
    await page.goto(portalHome);
    const intervals = ["青禾東站", "青禾西站", "明川北站", "明川南站"].map((name, index) => {
      const code = index < 2 ? "DEMO-A" : "DEMO-B";
      const location = newLocation({ code, name, city: "臺北市", district: "中正區", kind: "other", address: ["甲路", "乙路", "丙路", "丁路"][index] });
      return { institutionCode: code, startAt: `2027-12-0${index % 2 + 3}T08:00`, endAt: `2027-12-0${index % 2 + 3}T09:00`,
        location: { ...location, source: "user" as const } };
    });
    const plan = cancellationPlan({ caseNumber: "DEMO", progress, localId: "local", intervals })!;
    await handoffRemoval(page, plan, intervals.map(i => i.location.name), "本人核實");
    const summary = context.pages()[1];
    await expect(summary.getByText("案件編號：DEMO（共 4 個時段）")).toBeVisible();
    await expect(summary.getByText("時段來源：本人核實")).toBeVisible();
    const items = summary.getByRole("listitem");
    await expect(items).toHaveCount(4);
    for (const [index, item] of (await items.allInnerTexts()).entries()) {
      expect(item).toContain(intervals[index].location.name);
      expect(item).toContain(intervals[index].location.address);
      expect(item).toContain(intervals[index].startAt.replace("T", " "));
    }
    await expect(page.locator("#Grid_0__isCheck")).toBeChecked();
    await expect(page.locator("#Grid_1__isCheck")).not.toBeChecked();
    await expect(page.locator(progress === "審核中" ? "#withdraw" : "#delete")).toBeVisible();
  });
}

test("removal distinguishes no detail entry from an unreadable detail view", async ({ page }) => {
  await page.route("**/*", route => route.fulfill({ contentType: "text/html; charset=utf-8", body: `
    <table><tr><th>案件編號</th></tr><tr><td>DEMO</td><td id="action"></td></tr></table>
    <button>取消</button>` }));
  await page.goto(portalHome);
  const read = () => readSupportIntervals(page, "DEMO", "removal");
  expect(await read()).toEqual([]);
  await expect(readSupportIntervals(page, "OTHER", "removal")).rejects.toThrow("ambiguous_support_details");
  for (const control of ['<button>瀏覽</button>', '<a href="#">瀏覽</a><a href="#">瀏覽</a>', '<a href="#">瀏覽</a>']) {
    await page.locator("#action").evaluate((cell, html) => { cell.innerHTML = html; }, control);
    await expect(read()).rejects.toThrow("ambiguous_support_details");
  }
  await page.evaluate(() => document.body.insertAdjacentHTML("beforeend", `
    <table><tr><th>被支援機構代碼</th><th>開始日期</th><th>結束日期</th></tr>
    <tr><td>A</td><td>116/1/6 17:30</td><td>116/1/6 21:30</td></tr></table>`));
  expect(await read()).toEqual([{ institutionCode: "A", startAt: "2027-01-06T17:30", endAt: "2027-01-06T21:30" }]);
});
