import { expect, test } from "@playwright/test";
import { prepareRegister } from "../src/browser/register";
import { portalHome } from "../src/browser/portal";

test("one preview includes multiple locations and their separate intervals", async ({ page }) => {
  page.setDefaultTimeout(2500);
  await page.route(portalHome, route => route.fulfill({ contentType: "text/html; charset=utf-8", body: `
    <button>單筆申請</button><select id="srv_city"><option value="01">臺北市</option></select>
    <select id="srv_city_zip3code"><option value="100">中正區</option></select>
    <select id="filter"><option value="1">醫事</option><option value="2">非醫事</option></select>
    <span id="clinic-label"></span><div aria-labelledby="clinic-label"><b>搜尋機構</b></div><input type="search"><div role="treeitem"></div>
    <button id="add">新增</button><button>確定</button><table id="locations"></table>
    <section hidden><input id="EVENT_START_AD_TW"><label><input type="radio">持續</label>
    <button>calendar</button><button>calendar</button><div id="picker"></div>
    <select id="PRD_SDATE_HM"><option>1730</option></select>
    <select id="PRD_EDATE_HM"><option>2130</option></select><button id="time">新增時間</button>
    <table id="times"></table><button id="save">儲存</button></section>
    <button id="preview">請預覽確認內容無誤於下一步驟進行送審</button>
    <script>
    const search=document.querySelector('input[type=search]'), result=document.querySelector('[role=treeitem]');
    const names={A:'甲機構',B:'乙機構'};
    search.oninput=()=>result.textContent=names[search.value]+'('+search.value+')';
    let active, dates=[], history=[];
    add.onclick=()=>{
      const row=locations.insertRow(), link=document.createElement('a');
      row.insertCell().textContent=result.textContent; link.href='#'; link.textContent='時間輸入';
      row.insertCell().append(link);
      link.onclick=()=>{active=row; times.innerHTML=''; document.querySelector('section').hidden=false;};
    };
    for(const [i,cal] of [...document.querySelectorAll('section button')].slice(0,2).entries()){
      cal.onclick=()=>{
        picker.innerHTML='<span role="columnheader">年十一月 Toggle Date and Time Screens</span>';
        picker.firstChild.onclick=()=>{
          picker.innerHTML='<span role="columnheader">115年 Toggle Date and Time</span>';
          picker.firstChild.onclick=()=>{
            picker.innerHTML='<span>116</span>'; picker.firstChild.onclick=()=>{
              picker.innerHTML='<span hidden>12月</span><span>12月</span>'; picker.lastChild.onclick=()=>{
                picker.innerHTML='<span role="cell">3</span><span role="cell">3</span><span role="cell">5</span><span role="cell">5</span><span role="cell">3</span><span role="cell">5</span>';
                picker.onclick=e=>{if(e.target.matches('[role=cell]')){
                  dates[i]='116/12/'+e.target.textContent; picker.innerHTML=''; picker.onclick=null;
                }};
              };
            };
          };
        };
      };
    }
    time.onclick=()=>{const range=dates[0]+' 17:30 '+dates[1]+' 21:30';
      times.insertRow().insertCell().textContent=range; history.push(active.cells[0].textContent+' '+range);};
    save.onclick=()=>{active.insertCell().textContent=times.innerText; document.querySelector('section').hidden=true;};
    preview.onclick=()=>{document.body.innerHTML='<pre></pre><button>送審</button>';
      document.querySelector('pre').textContent=history.join(' | ');};
    </script>` }));
  await page.goto(portalHome);
  const time = (day: string) => ({
    startDate: "2027-12-" + day, endDate: "2027-12-" + day, startTime: "1730", endTime: "2130",
  });
  await expect(prepareRegister(page, [
    { name: "甲機構", code: "A", city: "台北市", district: "中正區", kind: "medical", times: [time("03"), time("05")] },
    { name: "乙機構", code: "B", city: "連江縣", kind: "other", times: [time("03")] },
  ])).resolves.toBe("ready_for_review");
  await expect(page.locator("pre")).toHaveText("甲機構(A) 116/12/3 17:30 116/12/3 21:30 | 甲機構(A) 116/12/5 17:30 116/12/5 21:30 | 乙機構(B) 116/12/3 17:30 116/12/3 21:30");
});
