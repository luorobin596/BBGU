import assert from "node:assert/strict";
import { chromium } from "playwright";
import { openSession } from "../../dist/browser/session.js";

const [lock, executablePath, action, marker] = process.argv.slice(2);
const fixture = "https://bbgu.test/retention";
const username = marker + "_USERNAME";
const password = marker + "_PASSWORD";
const cookieName = marker + "_COOKIE";
const caseNumber = marker + "_CASE";
const { context, close, closed } = await openSession(lock, options =>
  chromium.launch({ ...options, channel: "chromium", headless: true, executablePath }));
try {
  const page = context.pages()[0];
  await context.route(fixture, route => route.fulfill({
    contentType: "text/html; charset=utf-8",
    body: '<form><input id="username" autocomplete="username"><input id="password" type="password" autocomplete="current-password"><input id="case"></form><output></output>',
  }));
  await page.goto(fixture);

  const readFields = () => page.locator("input").evaluateAll(inputs => inputs.map(input => input.value));
  if (action === "seed") {
    await page.locator("#username").fill(username);
    await page.locator("#password").fill(password);
    await page.locator("#case").fill(caseNumber);
    assert.deepEqual(await readFields(), [username, password, caseNumber]);
    await context.addCookies([{ name: cookieName, value: marker + "_AUTH", url: fixture }]);
    assert.equal((await context.cookies())[0]?.value, marker + "_AUTH");
    const stored = await page.evaluate(async mark => {
      localStorage.setItem("fixture", mark + "_LOCAL");
      sessionStorage.setItem("fixture", mark + "_SESSION");
      const cache = await caches.open("fixture");
      await cache.put("/result", new Response(mark + "_CACHE"));
      document.querySelector("output").textContent = mark + "_RESULT";
      return [
        localStorage.getItem("fixture"),
        sessionStorage.getItem("fixture"),
        await (await cache.match("/result")).text(),
        document.querySelector("output").textContent,
      ];
    }, marker);
    assert.deepEqual(stored, ["LOCAL", "SESSION", "CACHE", "RESULT"].map(field => marker + "_" + field));
    process.send({ status: "seeded" });
    await new Promise(resolve => process.once("message", resolve));
  } else {
    assert.deepEqual(await context.cookies(), []);
    assert.deepEqual(await readFields(), ["", "", ""]);
    assert.deepEqual(await page.evaluate(async () => [localStorage.length, sessionStorage.length, await caches.keys()]), [0, 0, []]);
  }
  await page.close();
  await closed;
} finally {
  await close();
}
process.disconnect();
