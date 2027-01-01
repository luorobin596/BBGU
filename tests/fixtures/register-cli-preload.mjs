import os from "node:os";
import { syncBuiltinESMExports } from "node:module";
import { chromium } from "playwright";
import { portalHome } from "../../dist/browser/portal.js";
import { registerPage } from "./register-page.mjs";
import { sharedRegisterPage } from "./shared-register-page.mjs";

os.homedir = () => process.env.BBGU_TEST_DIRECTORY;
syncBuiltinESMExports();

const registerUrl = new URL("/fixture/register", portalHome).href;
const queryUrl = new URL("/fixture/query", portalHome).href;
const banner = `<a href="${registerUrl}">登錄</a><a href="${queryUrl}">案件查詢</a>`;
const queryResults = {
  empty: "<p>您輸入的條件範圍查無資料，請重新輸入</p><p>目前筆數 / 總筆數： 0 / 0</p>",
  external: `<p>查詢成功！共 1 筆資料</p><table><thead><tr><th>案件編號</th><th>申請進度</th><th>送審日期</th></tr></thead>
    <tbody><tr><td>DEMO-EXTERNAL</td><td>已核准</td><td>1161201</td></tr></tbody></table>`,
};
const queryPage = `
  <form id="main_form"><label>申請類別</label><select id="SearchType"><option value="01">登錄</option></select>
  <label>申請進度</label><label><input type="radio">其他狀態</label>
  ${Array.from({ length: 6 }, (_, i) => '<input type="checkbox" id="SearchStatus2_0' + (i + 1) + '">').join("")}
  <input id="SUP_ID"><input id="BAS_SEQ">
  <label>支援日期</label>
  <div><input id="from" readonly><button type="button" onclick="calendar('from')">calendar</button></div>
  <div><input id="to" readonly><button type="button" onclick="calendar('to')">calendar</button></div>
  <div id="picker"></div>
  <button type="button" onclick="result.hidden=false; globalThis.fixtureAction('searched')">送出</button></form>
  <div id="result" hidden>${queryResults[process.env.BBGU_TEST_QUERY_RESULT] ?? "<p>查詢成功！共 0 筆資料</p>"}</div>
  <script>
  function calendar(target) {
    const steps = [['columnheader', '年十一月 Toggle Date and Time Screens'], ['columnheader', '年 Toggle Date and Time Screens'],
      ['button', '116'], ['button', '12月']];
    function render(idx) {
      const options = steps[idx] ? [steps[idx]] : [3, 5, 13].map(day => ['cell', String(day)]);
      picker.replaceChildren(...options.map(([role, label]) => {
        const el = document.createElement('span');
        el.setAttribute('role', role);
        el.textContent = label;
        el.onclick = () => {
          if (idx < steps.length) render(idx + 1);
          else { document.getElementById(target).value = '116/12/' + label; picker.replaceChildren(); }
        };
        return el;
      }));
    }
    render(0);
  }
  </script>`;

const launch = chromium.launch.bind(chromium);
const visiblePreview = process.env.BBGU_TEST_VISIBLE_REGISTER === "1";
const executablePath = process.env.BBGU_TEST_CHROMIUM_EXECUTABLE;
chromium.launch = async options => {
  const browser = await launch(visiblePreview ? options : {
    ...options, channel: "chromium", headless: true, ...(executablePath ? { executablePath } : {}),
  });
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async options => {
    const context = await newContext(visiblePreview ? { ...options, serviceWorkers: "block" } : options);
    const actions = [];
    await context.exposeBinding("fixtureAction", (_, event) => actions.push(event));
    await context.route("**/*", route => {
      const register = process.env.BBGU_TEST_SHARED_LOCATIONS
        ? sharedRegisterPage(JSON.parse(process.env.BBGU_TEST_SHARED_LOCATIONS), "reorder")
        : registerPage.replace("DEMO-001", "DEMO-" + actions.length);
      const pages = new Map([[portalHome, banner], [registerUrl, register], [queryUrl, queryPage]]);
      const body = pages.get(route.request().url());
      if (body === undefined) return route.abort();
      if (route.request().url() === registerUrl) actions.push("prepare");
      const title = visiblePreview ? "<title>BBGU Register 離線驗收</title>" : "";
      return route.fulfill({ body: title + body, contentType: "text/html; charset=utf-8" });
    });
    const receive = async message => {
      try {
        if (message === "review") {
          const page = context.pages().find(page => new URL(page.url()).pathname === "/fixture/register");
          const prepared = await page.locator("pre").textContent();
          await page.getByLabel("覆核備註").fill("虛構人工修改");
          process.send({ prepared, editable: await page.getByLabel("覆核備註").inputValue(), actions });
          await page.close();
        }
        if (message === "close") {
          process.send({ actions });
          await context.close();
          process.disconnect();
        }
      } catch (error) {
        process.send({ fixtureError: error.stack });
      }
    };
    process.on("message", receive);
    context.on("close", () => process.off("message", receive));
    return context;
  };
  return browser;
};
