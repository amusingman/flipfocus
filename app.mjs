import { deadline, focusTotals, initialState, localDay, MINUTE_FIELDS, MODE_LABEL, nextPhase, PHASE_LABEL, timerDigits } from './timer-state.mjs';
import { setupHistory } from './history.mjs';
import { connectTimer, enableAudio, immersiveControls, registerOfflineSupport } from './mobile-runtime.mjs';

const byId = id => document.getElementById(id);
const app = byId('app');
const clock = byId('clock');
const modeButtons = [...document.querySelectorAll('[data-mode]')];
const primary = byId('primary');
const settings = byId('preferences');
const form = byId('preferences-form');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const primaryActions = { ready: 'start', running: 'pause', paused: 'resume', finished: 'next' };
const immersive = immersiveControls(app);
const request = connectTimer(applyState);
const history = setupHistory(request, showDialog);
let state = initialState();
let loaded = false;
let syncPending = false;
let nextSync = 0;
let errorTimer;
let rememberedTime;
let renderedStats;

function showError(message) {
  const error = byId('error');
  immersive.reveal();
  error.textContent = message;
  error.hidden = false;
  clearTimeout(errorTimer);
  errorTimer = setTimeout(() => { error.hidden = true; }, 6500);
}

function applyState(value) {
  state = value;
  loaded = true;
  render();
}

async function dispatch(type, data) {
  try {
    await request(type, data);
  } catch (error) {
    console.error(error);
    showError('计时器无法保存进度。请确认浏览器允许此网站存储数据。');
    return false;
  }
  return true;
}

function makeDigit(value) {
  const card = document.createElement('span');
  card.className = 'digit';
  card.dataset.value = value;
  for (const side of ['top', 'bottom']) {
    const half = document.createElement('span');
    half.className = `half ${side}`;
    const glyph = document.createElement('span');
    glyph.textContent = value;
    half.append(glyph);
    card.append(half);
  }
  return card;
}

function flip(card, value) {
  if (card.dataset.value === value) return;
  const [top, bottom] = card.children;
  const previous = card.dataset.value;
  card.querySelectorAll('.leaf').forEach(leaf => leaf.remove());
  card.dataset.value = value;
  if (!reduceMotion.matches) {
    for (const [source, kind] of [[top, 'turn-out'], [bottom, 'turn-in']]) {
      const leaf = source.cloneNode(true);
      leaf.classList.add('leaf', kind);
      leaf.firstChild.textContent = kind === 'turn-in' ? value : previous;
      leaf.addEventListener('animationend', () => {
        if (kind === 'turn-in' && card.dataset.value === value) bottom.firstChild.textContent = value;
        leaf.remove();
      }, { once: true });
      card.append(leaf);
    }
  }
  top.firstChild.textContent = value;
  bottom.firstChild.textContent = reduceMotion.matches ? value : previous;
}

function renderClock(value) {
  if (rememberedTime === value) return;
  if (rememberedTime?.length !== value.length) {
    const groups = value.split(':');
    clock.replaceChildren();
    groups.forEach((group, index) => {
      if (index) {
        const separator = document.createElement('span');
        separator.className = 'separator';
        separator.textContent = ':';
        separator.setAttribute('aria-hidden', 'true');
        clock.append(separator);
      }
      const digits = document.createElement('span');
      digits.className = 'digits';
      digits.setAttribute('aria-hidden', 'true');
      digits.append(...Array.from(group, makeDigit));
      clock.append(digits);
    });
    clock.classList.toggle('with-hours', groups.length === 3);
  } else {
    const values = value.replaceAll(':', '');
    clock.querySelectorAll('.digit').forEach((card, index) => flip(card, values[index]));
  }
  const labels = value.length >= 8 ? ['小时', '分', '秒'] : ['分', '秒'];
  clock.setAttribute('aria-label', value.split(':').map((part, index) => `${Number(part)} ${labels[index]}`).join(' '));
  rememberedTime = value;
}

function statusText() {
  const phase = state.mode === 'pomodoro' ? PHASE_LABEL[state.phase] : MODE_LABEL[state.mode];
  if (state.status === 'finished') return `${phase}已结束`;
  const status = state.status === 'paused' ? ' · 已暂停' : '';
  const round = state.mode === 'pomodoro' && state.phase === 'focus' ? ` · 第 ${state.cycle + 1} / 4 轮` : '';
  return `${phase}${round}${status}`;
}

function primaryText() {
  if (state.status === 'running') return '暂停';
  if (state.status === 'paused') return '继续';
  if (state.mode === 'pomodoro') {
    const phase = state.status === 'finished' ? nextPhase(state) : state.phase;
    return `开始${PHASE_LABEL[phase]}`;
  }
  return state.status === 'finished' ? '再计一次' : '开始计时';
}

function renderStats(now) {
  const day = localDay(now);
  if (renderedStats?.state === state && renderedStats.day === day) return;
  renderedStats = { state, day };
  history.update(state, day, loaded);
  const legacy = state.legacyStats?.day === day ? state.legacyStats : null;
  const totals = focusTotals(state.records.filter(record => record.day === day), legacy);
  const seconds = Math.floor(totals.time / 1000);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  const remainder = seconds % 60;
  let amount = seconds;
  if (hours) amount = `${hours} 小时 ${minutes} 分 ${remainder}`;
  else if (minutes) amount = remainder ? `${minutes} 分 ${remainder}` : minutes;
  byId('count').textContent = totals.count;
  byId('total').textContent = amount;
  byId('total-unit').textContent = seconds === 0 || (!hours && minutes && !remainder) ? '分钟' : '秒';
}

function render() {
  const now = Date.now();
  const active = state.status === 'running' || state.status === 'paused';
  const status = byId('phase');
  const statusLabel = statusText();
  if (status.textContent !== statusLabel) status.textContent = statusLabel;
  app.dataset.phase = state.mode === 'pomodoro' ? state.phase : state.mode;
  app.dataset.status = state.status;
  void immersive.syncWakeLock();
  modeButtons.forEach(button => {
    button.disabled = !loaded || active;
    button.setAttribute('aria-pressed', button.dataset.mode === state.mode);
  });
  byId('rounds').hidden = state.mode !== 'pomodoro';
  [...byId('rounds').children].forEach((marker, index) => marker.classList.toggle('done', index < state.cycle));
  byId('reset').disabled = !loaded || !active;
  byId('finish').hidden = !active || state.mode !== 'stopwatch';
  primary.disabled = !loaded;
  primary.textContent = primaryText();
  renderClock(timerDigits(state, now));
  renderStats(now);
}

function tick() {
  if (document.hidden) return;
  const now = Date.now();
  renderClock(timerDigits(state, now));
  renderStats(now);
  const end = deadline(state);
  if (end === null || now < end || now < nextSync || syncPending) return;
  syncPending = true;
  nextSync = now + 1000;
  void dispatch('read').finally(() => { syncPending = false; });
}

async function showDialog(dialog) {
  await immersive.exit();
  if (!dialog.open) dialog.showModal();
}

document.addEventListener('keydown', event => {
  if (document.querySelector('dialog[open]')) return;
  immersive.reveal();
  if (event.key === 'Escape') void immersive.exit();
});

modeButtons.forEach(button => button.addEventListener('click', () => { void dispatch('mode', { mode: button.dataset.mode }); }));
primary.addEventListener('click', () => {
  if (state.settings.sound) enableAudio();
  void dispatch(primaryActions[state.status]);
});
byId('reset').addEventListener('click', () => { void dispatch('reset'); });
byId('finish').addEventListener('click', () => { void dispatch('finish'); });
byId('fullscreen').addEventListener('click', () => { void immersive.toggle(); });
byId('settings').addEventListener('click', () => {
  if (!loaded || settings.open) return;
  MINUTE_FIELDS.forEach(name => { form.elements[name].value = state.settings[name]; });
  form.elements.sound.checked = state.settings.sound;
  byId('form-error').hidden = true;
  void showDialog(settings);
});
byId('cancel').addEventListener('click', () => settings.close());
form.addEventListener('submit', async event => {
  event.preventDefault();
  const save = byId('save');
  save.disabled = true;
  const preferences = Object.fromEntries(MINUTE_FIELDS.map(name => [name, form.elements[name].valueAsNumber]));
  preferences.sound = form.elements.sound.checked;
  preferences.notifications = false;
  if (preferences.sound) enableAudio();
  try {
    await request('settings', { settings: preferences });
    settings.close();
  } catch (error) {
    console.error(error);
    byId('form-error').textContent = '设置保存失败，请重试。';
    byId('form-error').hidden = false;
  } finally {
    save.disabled = false;
  }
});

window.addEventListener('pageshow', () => { void dispatch('read'); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) void dispatch('read'); });
render();
void dispatch('read');
setInterval(tick, 180);

registerOfflineSupport();
