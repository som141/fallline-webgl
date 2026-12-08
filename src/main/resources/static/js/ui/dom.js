const numberFormat = new Intl.NumberFormat('ko-KR');
const dateFormat = new Intl.DateTimeFormat('ko-KR', {
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});

export const el = id => document.getElementById(id);
export const number = value => numberFormat.format(value);

export function duration(ms) {
  const tenths = Math.max(0, Math.floor(ms / 100));
  const minutes = String(Math.floor(tenths / 600)).padStart(2, '0');
  const seconds = String(Math.floor(tenths / 10) % 60).padStart(2, '0');
  return `${minutes}:${seconds}.${tenths % 10}`;
}

function localDate(iso) {
  const parts = Object.fromEntries(dateFormat.formatToParts(new Date(iso))
    .map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`;
}

export function setMessage(element, message) {
  if (element.textContent !== message) element.textContent = message;
  element.hidden = !message;
}

function createTable(container, id, columns) {
  const table = document.createElement('table');
  const header = table.createTHead().insertRow();
  for (const [, title] of columns) {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = title;
    header.append(th);
  }
  const body = table.createTBody();
  body.id = id;
  container.append(table);
  return records => {
    body.replaceChildren();
    for (const record of records) {
      const row = body.insertRow();
      for (const [key, , format = String] of columns) {
        const cell = row.insertCell();
        cell.textContent = format(record[key]);
        if (key === 'score') cell.className = 'table-score';
      }
    }
    container.hidden = records.length === 0;
  };
}

export function createRecordViews() {
  const nickname = ['nickname', '닉네임'];
  const stats = [
    ['score', '점수', number], ['level', '레벨', number], ['linesCleared', '지운 줄', number],
    ['playTimeMs', '시간', duration], ['registeredAt', '등록 시각', localDate],
  ];
  const renderRanks = createTable(el('leaderboard-table'), 'leaderboard-body', [['rank', '순위'], nickname, ...stats]);
  const renderMine = createTable(el('personal-table'), 'personal-history-body', stats);
  const renderAll = createTable(el('all-records-table'), 'all-records-body', [nickname, ...stats]);
  const summary = el('personal-best-summary');
  renderRanks([]);
  renderMine([]);
  renderAll([]);

  return {
    leaderboard(data) {
      el('leaderboard-count').textContent = data
        ? `상위 ${number(data.entries.length)}명 · 전체 ${number(data.totalPlayers)}명`
        : '상위 10명';
      renderRanks(data?.entries ?? []);
    },
    all(data) {
      el('records-count').textContent = data ? `최신 등록순 · 총 ${number(data.totalCount)}건` : '최신 등록순';
      renderAll(data?.records ?? []);
    },
    personal(data) {
      summary.replaceChildren();
      summary.hidden = !data;
      if (data) {
        const best = data.bestRecord;
        const metrics = [
          ['현재 순위', data.currentRank ?? '—'],
          ['최고 점수', best ? number(best.score) : '—'],
          ['최고 기록 줄 수 / 시간', best ? `${number(best.linesCleared)}줄 / ${duration(best.playTimeMs)}` : '—'],
          ['총 플레이 횟수', number(data.totalCount)],
        ];
        for (const [label, value] of metrics) {
          const item = document.createElement('div');
          const dt = document.createElement('dt');
          const dd = document.createElement('dd');
          dt.textContent = label;
          dd.textContent = value;
          item.append(dt, dd);
          summary.append(item);
        }
      }
      renderMine(data?.records ?? []);
    },
  };
}

export function bindRecordTabs(onSelect) {
  const tabs = [...el('record-tabs').querySelectorAll('[role=tab]')];
  function select(index) {
    tabs.forEach((tab, i) => {
      const selected = i === index;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
      el(tab.getAttribute('aria-controls')).hidden = !selected;
    });
    onSelect(index);
  }
  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => select(index));
    tab.addEventListener('keydown', event => {
      const offsets = { ArrowLeft: -1, ArrowRight: 1 };
      let next = index;
      if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = tabs.length - 1;
      else if (offsets[event.key]) next = (index + offsets[event.key] + tabs.length) % tabs.length;
      else return;
      event.preventDefault();
      select(next);
      tabs[next].focus();
    });
  });
}
