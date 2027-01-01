export const registerPage = `
    <div id="main_form"><input type="text" readonly id="SUP_ID" value="  DEMO-001  "></div>
    <button>單筆申請</button><select id="srv_city"><option value="01">臺北市</option><option value="91">連江縣</option></select>
    <select id="srv_city_zip3code"><option value="100">中正區</option></select>
    <div><select id="filter"><option value="1">醫事</option><option value="2">非醫事</option></select>
    <span id="clinic-label"></span><div class="select2-container" aria-labelledby="clinic-label"><b>搜尋機構</b></div></div><div class="select2-dropdown" hidden><input type="search"><div role="treeitem"></div></div>
    <button id="add">新增</button><button>確定</button><table id="locations"></table>
    <section hidden><label><input type="radio">持續</label>
    <div><input id="EVENT_START_AD_TW"><button>calendar</button></div><div><input id="endDate"><button>calendar</button></div><div id="picker"></div>
    <select id="PRD_SDATE_HM"><option>1730</option></select>
    <select id="PRD_EDATE_HM"><option>2130</option></select><button id="time">新增時間</button>
    <table id="times"></table><button id="save">儲存</button></section>
    <button id="preview">請預覽確認內容無誤於下一步驟進行送審</button>
    <script>
    const search=document.querySelector('input[type=search]'), result=document.querySelector('[role=treeitem]');
    const panel=document.querySelector('.select2-dropdown');
    document.querySelector('b').onclick=()=>panel.hidden=false;
    result.onclick=()=>panel.hidden=true;
    const names={A:'甲機構',B:'乙機構'};
    search.oninput=()=>{
      const code=Object.keys(names).find(code=>code===search.value || names[code].includes(search.value));
      result.textContent=code ? names[code]+'('+code+')' : '';
    };
    let active, dates=[], history=[];
    add.onclick=()=>{
      const row=locations.insertRow(), link=document.createElement('a');
      row.insertCell().textContent=names[search.value]; row.insertCell().textContent=search.value;
      link.href='#'; link.textContent='時間輸入';
      row.insertCell().append(link);
      link.onclick=()=>{active=row; times.innerHTML=''; document.querySelector('section').hidden=false;};
    };
    for(const [i,cal] of [...document.querySelectorAll('section button')].slice(0,2).entries()){
      cal.onclick=()=>{
        picker.innerHTML='<span role="columnheader">年十一月 Toggle Date and Time Screens</span>';
        picker.firstChild.onclick=()=>{
          picker.innerHTML=i===0 ? '<span role="columnheader">115年</span>' : '<span role="columnheader">115年 Toggle Date and Time</span>';
          picker.firstChild.onclick=()=>{
            picker.innerHTML='<span>116</span>'; picker.firstChild.onclick=()=>{
              picker.innerHTML=i===0 ? '<span>12月</span>' : '<span>12月</span><span hidden>12月</span>'; picker.firstChild.onclick=()=>{
                picker.innerHTML='<span role="cell" class="old">3</span><span role="cell">13</span><span role="cell" class="new">5</span><span role="cell">15</span><span role="cell">3</span><span role="cell">5</span>';
                picker.onclick=e=>{if(e.target.matches('[role=cell]')){
                  dates[i]=(e.target.matches('.old,.new')?'116/11/':'116/12/')+e.target.textContent;
                  document.querySelector(i===0?'#EVENT_START_AD_TW':'#endDate').value=dates[i]; picker.innerHTML=''; picker.onclick=null;
                }};
              };
            };
          };
        };
      };
    }
    time.onclick=()=>{const range=dates[0]+' 17:30 '+dates[1]+' 21:30';
      times.insertRow().insertCell().textContent=range; history.push(active.cells[0].textContent+' '+range);};
    save.onclick=()=>{active.insertCell().innerHTML='<div aria-labelledby="clinic-label"><b>已儲存</b></div><input type="search"><div role="treeitem">乙機構(B)</div>'; document.querySelector('section').hidden=true;};
    preview.onclick=()=>{
      document.querySelector('#main_form').remove();
      const prompt=document.createElement('div');
      prompt.innerHTML='<p>確定要送此筆支援資料？</p><button>確定</button>';
      document.body.append(prompt);
      prompt.querySelector('button').onclick=showPreview;
    };
    function showPreview(){document.body.innerHTML='<pre></pre><label>覆核備註<input id="review-note"></label><button id="submit-final">送審</button>';
      document.querySelector('#submit-final').onclick=()=>globalThis.fixtureAction?.('submit');
      document.querySelector('pre').textContent=history.join(' | ');};
    </script>`;
