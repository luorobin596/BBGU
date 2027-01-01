import { expect, test } from "@playwright/test";
import { matchesClinicOption, matchesClinicRow, prepareRegister, type Visit } from "../src/browser/register";
import { portalHome } from "../src/browser/portal";
import { sharedRegisterPage } from "./fixtures/shared-register-page.mjs";

const locations = [
  { name: "青禾站", code: "DEMO-A", address: "甲路 10 號", optionKey: "east" },
  { name: "青禾站", code: "DEMO-A", address: "乙路 20 號", optionKey: "west" },
  { name: "明川北站", code: "DEMO-B", address: "丙路 30 號" },
  { name: "明川南站", code: "DEMO-B", address: "丁路 40 號" },
];
const visits = (kind: "medical" | "other"): Visit[] => locations.map((location, i) => {
  const date = i % 2 ? "2027-12-05" : "2027-12-03";
  const [startTime, endTime] = [["0800","0900"],["0900","1000"],["1000","1100"],["1300","1400"]][i];
  return { ...location, city: "臺北市", district: "中正區", kind, times: [{ startDate: date, endDate: date, startTime, endTime }] };
});

test("option and row matching require the complete verified location", () => {
  const location = locations[0];
  expect(matchesClinicOption("青禾站(DEMO-A) 甲路 10 號", location, "east")).toBe(true);
  expect(matchesClinicOption("青禾站(DEMO-A) 乙路 20 號", location, "west")).toBe(false);
  expect(matchesClinicOption("青禾站(DEMO-A) 甲路 10 號", location, "west")).toBe(false);
  expect(matchesClinicRow(["青禾站", "DEMO-A", "乙路 20 號"], location, "DEMO-A", "east")).toBe(false);
  expect(matchesClinicRow(["青禾站(DEMO-A)", "甲路 10 號"], location, "DEMO-A", "east")).toBe(true);
});

for (const kind of ["medical", "other"] as const) {
  test(kind + " four locations with reordered rows and address-bearing options reach one preview", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    page.setDefaultTimeout(2500);
    await page.route("**/*", route => route.request().url() === portalHome
      ? route.fulfill({ contentType: "text/html; charset=utf-8", body: sharedRegisterPage(locations, "reorder") }) : route.abort());
    await page.goto(portalHome);
    await expect(prepareRegister(page, visits(kind))).resolves.toBe("DEMO-FOUR");
    const actions = await page.evaluate(() => (window as any).actions as [string, string][]);
    expect(actions.filter(([a]) => a === "select")).toHaveLength(4);
    expect(actions.filter(([a]) => a === "time")).toHaveLength(4);
    expect(actions.filter(([a]) => a === "save")).toHaveLength(4);
    expect(actions.filter(([a]) => a === "preview")).toHaveLength(1);
    expect(actions.some(([a]) => a === "submit")).toBe(false);
    await expect(page.locator("pre")).toContainText("116/12/5 13:00 116/12/5 14:00");
    expect(errors).toEqual([]);
  });
}

for (const fault of ["missing", "duplicate", "overwrite", "interrupted", "bad-time"]) {
  test(fault + " stops without retry, preview or submission", async ({ page }) => {
    page.setDefaultTimeout(1200);
    await page.route("**/*", route => route.request().url() === portalHome
      ? route.fulfill({ contentType: "text/html; charset=utf-8", body: sharedRegisterPage(locations, fault) }) : route.abort());
    await page.goto(portalHome);
    await expect(prepareRegister(page, visits("medical"))).rejects.toThrow();
    const actions = await page.evaluate(() => (window as any).actions as [string, string][]);
    expect(actions.filter(([a]) => a === "add").length).toBeLessThanOrEqual(2);
    expect(actions.filter(([a]) => a === "select").length).toBeLessThanOrEqual(2);
    expect(actions.some(([a]) => a === "preview" || a === "submit")).toBe(false);
    if (fault === "missing" || fault === "duplicate") expect(actions.filter(([a]) => a === "add")).toHaveLength(1);
    if (fault === "bad-time") expect(actions.filter(([a]) => a === "save")).toHaveLength(1);
  });
}
