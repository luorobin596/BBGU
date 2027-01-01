export function sharedRegisterPage(options, fault = "") {
  const data = JSON.stringify({ options, fault }).replaceAll("<", "\\u003c");
  return `<!doctype html><meta charset="utf-8">
  <div id="main_form"><input type="text" readonly id="SUP_ID" value="DEMO-FOUR"></div>
  <button>單筆申請</button>
  <select id="srv_city"><option value="01">臺北市</option></select>
  <select id="srv_city_zip3code"><option value="100">中正區</option></select>
  <div><select id="filter"><option value="1">醫事</option><option value="2">非醫事</option></select>
    <span id="clinic-label"></span><div class="select2-container" aria-labelledby="clinic-label"><b>搜尋</b></div></div>
  <div class="select2-dropdown" hidden><input type="search"><div id="results"></div></div>
  <button id="add">新增</button><button id="confirm">確定</button><table id="locations"></table>
  <section hidden><label><input type="radio">持續</label>
    <div><input id="EVENT_START_AD_TW"><button class="calendar">calendar</button></div>
    <div><input id="endDate"><button class="calendar">calendar</button></div><div id="picker"></div>
    <select id="PRD_SDATE_HM"></select><select id="PRD_EDATE_HM"></select>
    <button id="time">新增時間</button><table id="times"></table><button id="save">儲存</button>
  </section><button id="preview">請預覽確認內容無誤於下一步驟進行送審</button>
  <script>
  const {options, fault} = ${data};
  window.actions = [];
  const log = (action, value) => actions.push([action, value]);
  const panel = document.querySelector('.select2-dropdown'), search = panel.querySelector('input');
  document.querySelector('b').onclick = () => { panel.hidden = false; };
  let selected, active, dates = [], history = [], count = 0;
  search.oninput = () => {
    results.replaceChildren();
    let candidates = options.filter(o => o.code === search.value || o.name.includes(search.value));
    if (fault === 'missing' && count === 1) candidates = options.filter(o => o.code !== search.value).slice(0,1);
    if (fault === 'duplicate' && count === 1) candidates = [...candidates, ...candidates];
    for (const option of candidates) {
      const el = document.createElement('div'); el.setAttribute('role','treeitem');
      if (option.optionKey) el.dataset.locationKey = option.optionKey;
      el.textContent = option.name + '(' + option.code + ') ' + (option.address || '');
      el.onclick = () => { selected = option; log('select', option.name); panel.hidden = true; };
      results.append(el);
    }
  };
  add.onclick = () => {
    count++; log('add', selected.name);
    if (fault === 'overwrite' && count === 2) locations.replaceChildren();
    const row = locations.insertRow();
    if (selected.optionKey) row.dataset.locationKey = selected.optionKey;
    row.insertCell().textContent = selected.name; row.insertCell().textContent = selected.code;
    row.insertCell().textContent = selected.address || '';
    const link = document.createElement('a'); link.href = '#'; link.textContent = '時間輸入';
    row.insertCell().append(link);
    link.onclick = e => { e.preventDefault(); active = row; times.replaceChildren(); document.querySelector('section').hidden = false; };
    if (fault === 'reorder') locations.prepend(row);
  };
  for (const select of document.querySelectorAll('#PRD_SDATE_HM,#PRD_EDATE_HM')) {
    for (const value of ['0800','0900','1000','1100','1200','1300','1400','1500']) select.add(new Option(value,value));
  }
  for (const [i, cal] of [...document.querySelectorAll('.calendar')].entries()) {
    cal.onclick = () => {
      picker.onclick = null;
      picker.innerHTML = '<span role="columnheader">年十一月 Toggle Date and Time Screens</span>';
      picker.firstChild.onclick = () => {
        picker.innerHTML = '<span role="columnheader">115年 Toggle Date and Time Screens</span>';
        picker.firstChild.onclick = () => {
          picker.innerHTML = '<span>116</span>'; picker.firstChild.onclick = () => {
            picker.innerHTML = '<span>12月</span>'; picker.firstChild.onclick = () => {
              picker.replaceChildren(...Array.from({length:31}, (_, d) => {
                const el = document.createElement('span'); el.setAttribute('role','cell'); el.textContent = d + 1;
                el.onclick = () => {
                  dates[i] = '116/12/' + (d + 1);
                  document.querySelector(i ? '#endDate' : '#EVENT_START_AD_TW').value = dates[i];
                  picker.replaceChildren();
                }; return el;
              }));
            };
          };
        };
      };
    };
  }
  time.onclick = () => {
    const start = document.querySelector('#PRD_SDATE_HM').value, end = document.querySelector('#PRD_EDATE_HM').value;
    const clock = s => s.slice(0,2) + ':' + s.slice(2);
    const range = dates[0] + ' ' + clock(start) + ' ' + dates[1] + ' ' + clock(end);
    log('time', active.cells[0].textContent);
    times.insertRow().insertCell().textContent = fault === 'bad-time' && count === 2 ? '無法核對' : range;
    history.push(active.cells[0].textContent + ' ' + range);
  };
  save.onclick = () => {
    log('save', active.cells[0].textContent);
    if (fault === 'interrupted' && count === 2) locations.firstElementChild.remove();
    document.querySelector('section').hidden = true;
  };
  preview.onclick = () => {
    log('preview'); document.querySelector('#main_form').remove();
    const prompt = document.createElement('div'); prompt.innerHTML = '<p>確定要送此筆支援資料？</p><button>確定</button>';
    document.body.append(prompt);
    prompt.querySelector('button').onclick = () => {
      const captured = window.actions;
      document.body.innerHTML = '<pre></pre><label>覆核備註<input></label><button id="submit">送審</button>';
      window.actions = captured; document.querySelector('pre').textContent = history.join(' | ');
      document.querySelector('#submit').onclick = () => log('submit');
    };
  };
  </script>`;
}
