import { canAddNote, focusTotals, localDay, MODE_LABEL, NOTE_LIMIT } from './timer-state.mjs';

const PAGE_SIZE = 30;
const dateLabel = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'numeric', day: 'numeric' });
const timeLabel = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function dateForDay(day) {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(year, month - 1, date);
}

function sevenDays(now) {
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(now);
    date.setDate(date.getDate() + index - 6);
    return localDay(date);
  });
}

function formatDuration(time) {
  const seconds = Math.floor(time / 1000);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  const remainder = seconds % 60;
  return [hours && `${hours} 小时`, minutes && `${minutes} 分`, remainder && `${remainder} 秒`].filter(Boolean).join(' ') || '0 秒';
}

export function setupHistory(request, showDialog) {
  const byId = id => document.getElementById(id);
  const history = byId('history');
  const editor = byId('note-dialog');
  const noteText = byId('note-text');
  const quickNote = byId('finished-note');
  const openButton = byId('history-open');
  const rangeButtons = [...history.querySelectorAll('[data-range]')];
  let snapshot;
  let shown = PAGE_SIZE;
  let range = 'week';
  let today;
  let editingId;

  noteText.maxLength = NOTE_LIMIT;
  byId('note-limit').textContent = `最多 ${NOTE_LIMIT} 字符，留空保存可清除备注。`;

  function renderChart(days, groups, legacy) {
    const chart = byId('week-chart');
    chart.hidden = range !== 'week';
    if (chart.hidden) return;
    const values = days.map(day => focusTotals(groups.get(day) ?? [], legacy?.day === day ? legacy : null).time);
    const maximum = Math.max(...values, 1);
    chart.replaceChildren(...days.map((day, index) => {
      const date = dateForDay(day);
      const item = element('li');
      const label = `${dateLabel.format(date)}，${formatDuration(values[index])}`;
      item.setAttribute('aria-label', label);
      item.title = label;
      const track = element('div', undefined, 'week-track');
      const bar = element('span', undefined, 'week-bar');
      bar.style.height = `${values[index] / maximum * 100}%`;
      track.append(bar);
      item.append(track, element('span', `${date.getMonth() + 1}/${date.getDate()}`));
      return item;
    }));
  }

  async function edit(record) {
    if (!canAddNote(record) || editor.open) return;
    editingId = record.id;
    noteText.value = record.note;
    byId('note-session').textContent = `${MODE_LABEL[record.mode]} · ${formatDuration(record.elapsed)}`;
    byId('note-error').hidden = true;
    await showDialog(editor);
  }

  function recordItem(record) {
    const item = element('li', undefined, 'record');
    const line = element('div', undefined, 'record-line');
    const label = element('div', undefined, 'record-label');
    label.append(element('strong', MODE_LABEL[record.mode]), element('time', timeLabel.format(record.endedAt)));
    line.append(label, element('span', formatDuration(record.elapsed), 'record-duration'));
    if (canAddNote(record)) {
      const button = element('button', record.note ? '编辑备注' : '写备注', 'quiet');
      button.type = 'button';
      button.dataset.recordId = record.id;
      button.addEventListener('click', () => { void edit(record); });
      line.append(button);
    }
    item.append(line);
    if (record.note) item.append(element('p', record.note, 'record-note'));
    return item;
  }

  function render() {
    const days = sevenDays(Date.now());
    const shownDays = new Set(range === 'today' ? [today] : days);
    const includes = day => range === 'all' || shownDays.has(day);
    const records = snapshot.records.filter(record => includes(record.day));
    const legacy = snapshot.legacyStats && includes(snapshot.legacyStats.day) ? snapshot.legacyStats : null;
    const totals = focusTotals(records, legacy);
    byId('history-count').textContent = `${totals.count} 次`;
    byId('history-time').textContent = formatDuration(totals.time);
    byId('history-empty').hidden = totals.count !== 0;
    byId('history-more').hidden = shown >= records.length;
    rangeButtons.forEach(button => button.setAttribute('aria-pressed', button.dataset.range === range));

    const groups = new Map();
    for (const record of records) {
      if (!groups.has(record.day)) groups.set(record.day, []);
      groups.get(record.day).push(record);
    }
    if (legacy && !groups.has(legacy.day)) groups.set(legacy.day, []);
    renderChart(days, groups, legacy);

    const sections = [];
    let remaining = shown;
    const dayGroups = [...groups].sort(([a], [b]) => dateForDay(b) - dateForDay(a));
    for (const [day, dayRecords] of dayGroups) {
      const older = legacy?.day === day ? legacy : null;
      if (!remaining && !older) continue;
      const section = element('section', undefined, 'history-day');
      const header = element('div', undefined, 'day-heading');
      const summary = focusTotals(dayRecords, older);
      header.append(element('h3', dateLabel.format(dateForDay(day))), element('span', `${summary.count} 次 · ${formatDuration(summary.time)}`));
      section.append(header);
      if (older) section.append(element('p', `旧版汇总 · ${older.count} 次 · ${formatDuration(older.time)}`, 'field-note legacy-summary'));
      if (remaining && dayRecords.length) {
        const visible = dayRecords.slice(0, remaining);
        const list = element('ul', undefined, 'day-records');
        list.append(...visible.map(recordItem));
        section.append(list);
        remaining -= visible.length;
      }
      sections.push(section);
    }
    byId('history-days').replaceChildren(...sections);
  }

  openButton.addEventListener('click', async () => {
    if (!snapshot || history.open) return;
    render();
    await showDialog(history);
  });
  byId('history-close').addEventListener('click', () => history.close());
  rangeButtons.forEach(button => button.addEventListener('click', () => {
    range = button.dataset.range;
    shown = PAGE_SIZE;
    render();
  }));
  byId('history-more').addEventListener('click', () => { shown += PAGE_SIZE; render(); });
  quickNote.addEventListener('click', () => { void edit(snapshot?.records[0]); });
  byId('note-cancel').addEventListener('click', () => editor.close());
  editor.addEventListener('close', () => {
    if (history.open) {
      const button = history.querySelector(`[data-record-id="${CSS.escape(editingId)}"]`);
      (button ?? byId('history-close')).focus();
    }
  });

  byId('note-form').addEventListener('submit', async event => {
    event.preventDefault();
    const save = byId('note-save');
    save.disabled = true;
    try {
      await request('note', { id: editingId, note: noteText.value });
      editor.close();
    } catch (error) {
      console.error(error);
      byId('note-error').textContent = '备注保存失败，请重试。';
      byId('note-error').hidden = false;
    } finally {
      save.disabled = false;
    }
  });

  return {
    update(state, day, loaded) {
      const changed = state !== snapshot || day !== today;
      snapshot = state;
      today = day;
      openButton.disabled = !loaded;
      const completed = state.status === 'finished' && state.records[0]?.id === state.finishedRecordId ? state.records[0] : null;
      quickNote.hidden = !loaded || !canAddNote(completed);
      quickNote.textContent = completed?.note ? '编辑备注' : '写备注';
      if (history.open && changed) render();
    }
  };
}
