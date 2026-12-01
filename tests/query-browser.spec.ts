import { expect, test } from "@playwright/test";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { inspectQueryPage, validateListQuery } from "../src/browser/query";
import { portalHome } from "../src/browser/portal";

test("reads recorded columns, prints only the requested row, and stays on results", async ({ page }, info) => {
  await page.route("**/print/*", r => r.fulfill({ headers: { "Content-Disposition": 'attachment; filename="case.txt"' }, body: "TEST" }));
  await page.route(portalHome, r => r.fulfill({ contentType: "text/html; charset=utf-8", body: `
    <form id="main_form"><label>申請類別</label><select id="SearchType"><option value="01">登錄</option></select>
    <label>申請進度</label><label><input type="radio">其他狀態</label>
    ${Array.from({length:6}, (_,i)=>'<input type="checkbox" checked id="SearchStatus2_0'+(i+1)+'">').join('')}
    ${['SUP_ID','BAS_SEQ','BAS_NAME','DOC_SEQ','DOC_NAME'].map(id=>'<input id="'+id+'">').join('')}
    <button type="button" onclick="document.querySelector('section').hidden=false">送出</button></form>
    <section hidden><p>查詢成功！共 2 筆資料</p><table><tr><th>案件編號</th><th>申請進度</th><th>送審日期</th><th>管理</th></tr>
    ${['A','B'].map(id=>'<tr><td>'+id+'</td><td>已核准</td><td>1151104</td><td><a href="/print/'+id+'">列印</a></td></tr>').join('')}</table></section>` }));
  await page.goto(portalHome);
  // Use a date range in production for searches spanning several different case numbers.
  const q = { category: "register" as const, caseNumber: "B", progress: ["已核准"], institutionName: "範例", printCaseNumber: "B" };
  await expect(inspectQueryPage(page, q, info.outputDir)).rejects.toThrow("unexpected_result");
  await page.goto(portalHome);
  await page.getByRole("cell", { name: "A", includeHidden: true, exact: true }).evaluate(cell=>cell.parentElement!.remove());
  await page.locator("section p").evaluate(p=>p.textContent="查詢成功！共 1 筆資料");
  const result = await inspectQueryPage(page, q, info.outputDir);
  expect(result).toEqual({ cases: [{ caseNumber: "B", progress: "已核准", rocSubmittedDate: "1151104" }], total: 1, downloaded: true });
  await expect(page.locator("#SearchStatus2_02")).toBeChecked();
  await expect(page.locator("#SearchStatus2_01")).not.toBeChecked();
  await expect(page.locator("#BAS_NAME")).toHaveValue("範例");
  expect(await readFile(join(info.outputDir, (await readdir(info.outputDir)).find(s=>s.startsWith("BBGU-"))!, "case.txt"), "utf8")).toBe("TEST");
  expect(page.url()).toBe(portalHome);
});

test("rejects unsupported dates and missing query key", () => {
  const query = { category: "change" as const, progress: ["退回"] };
  expect(()=>validateListQuery(query)).toThrow("missing_query_key");
  for (const dates of [{from:"2023-08-01", to:"2023-08-02"},{from:"2024-01-01", to:"2026-01-02"}])
    expect(()=>validateListQuery({...query, dates})).toThrow("portal_date_limit");
});

test("draft query verifies both recorded calendar selections before submitting", async ({ page }) => {
  await page.route(portalHome, r => r.fulfill({ contentType: "text/html; charset=utf-8", body: `
    <form id="main_form"><label>申請類別</label><select id="SearchType"><option value="03">註銷</option></select>
    <label>申請進度</label><label><input type="radio">未送審</label>
    ${['SUP_ID','BAS_SEQ','BAS_NAME','DOC_SEQ','DOC_NAME'].map(id=>'<input id="'+id+'">').join('')}
    <label>支援日期</label>
    <input id="start" readonly><button type="button" onclick="calendar('start')">calendar</button>
    <input id="end" readonly><button type="button" onclick="calendar('end')">calendar</button>
    <div id="picker"></div><button type="button" onclick="result.hidden=false">送出</button></form>
    <p hidden id="result">查詢成功！共 0 筆資料</p>
    <script>
    function calendar(target){
      const steps=[['columnheader','年十一月 Toggle Date and Time Screens'],['columnheader','年 Toggle Date and Time Screens'],
        ['button','115'],['button','12月'],['cell','4']];
      function render(i){
        const el=document.createElement('span');el.setAttribute('role',steps[i][0]);el.textContent=steps[i][1];
        el.onclick=()=>{if(i+1<steps.length)render(i+1);else {document.getElementById(target).value='115/12/04';picker.replaceChildren();}};
        picker.replaceChildren(el);
      }
      render(0);
    }</script>` }));
  await page.goto(portalHome);
  const results = await inspectQueryPage(page, { category: "cancel", progress: ["未送審"], dates: {from: "2026-12-04", to: "2026-12-04"} });
  expect(results).toEqual({ cases: [], total: 0, downloaded: false });
});

test("recorded status checkboxes work with an unnamed mode radio and omitted optional fields", async ({ page }) => {
  await page.route(portalHome, route => route.fulfill({ contentType: "text/html; charset=utf-8", body: `
    <form id="main_form"><label>申請類別</label><select id="SearchType"><option value="01">登錄</option></select>
    <label>申請進度</label><input id="other" type="radio">其他狀態
    ${Array.from({ length: 6 }, (_, i) => '<input type="checkbox" onchange="other.checked=true" id="SearchStatus2_0'+(i+1)+'">').join("")}
    <input id="DOC_NAME" hidden value="fixture"><input id="SUP_ID"><button type="button" onclick="if(other.checked) result.hidden=false">送出</button></form>
    <p id="result" hidden>查詢成功！共 0 筆資料</p>` }));
  await page.goto(portalHome);
  page.setDefaultTimeout(1000);
  const q = { category: "register" as const, caseNumber: "TEST", progress: ["審核中", "已核准"] };
  await expect(inspectQueryPage(page, q)).resolves.toMatchObject({total: 0});
  await page.reload();
  await page.locator("#SearchType").evaluate(node => node.remove());
  let step = "";
  await expect(inspectQueryPage(page, q, undefined, next => { step = next; })).rejects.toThrow();
  expect(step).toBe("選取申請類別（SearchType）");
});
