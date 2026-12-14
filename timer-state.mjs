export const STORAGE_KEY = 'flipFocus';
export const MINUTE = 60_000;
export const MODE_LABEL = { pomodoro: '番茄钟', countdown: '倒计时', stopwatch: '正计时' };
export const PHASE_LABEL = { focus: '专注', short: '短休息', long: '长休息' };
export const MINUTE_FIELDS = ['focus', 'short', 'long', 'countdown'];
export const NOTE_LIMIT = 500;

export function initialState() {
  return {
    settings: { focus: 25, short: 5, long: 15, countdown: 25, sound: true, notifications: true },
    mode: 'pomodoro', phase: 'focus', cycle: 0,
    status: 'ready', startedAt: null, elapsed: 0, duration: 0,
    records: [], legacyStats: null, finishedRecordId: null
  };
}

export function upgradeState(stored) {
  if (!stored) return initialState();
  if (Array.isArray(stored.records)) return stored;
  const { today, ...timer } = stored;
  return { ...timer, records: [], legacyStats: today ?? null, finishedRecordId: null };
}

export function localDay(value) {
  const date = new Date(value);
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}

export function canAddNote(record) {
  return Boolean(record && record.elapsed > 10 * MINUTE);
}

export function focusTotals(records, legacyStats) {
  const time = records.reduce((sum, record) => sum + record.elapsed, legacyStats?.time ?? 0);
  return { time, count: records.length + (legacyStats?.count ?? 0) };
}

export function durationFor(state) {
  if (state.mode === 'stopwatch') return 0;
  const field = state.mode === 'pomodoro' ? state.phase : 'countdown';
  return state.settings[field] * MINUTE;
}

export function nextPhase(state) {
  if (state.phase !== 'focus') return 'focus';
  return state.cycle === 4 ? 'long' : 'short';
}

export function elapsedAt(state, now) {
  const activeTime = state.status === 'running' ? Math.max(0, now - state.startedAt) : 0;
  const elapsed = state.elapsed + activeTime;
  return state.mode === 'stopwatch' ? elapsed : Math.min(elapsed, state.duration);
}

export function deadline(state) {
  if (state.status !== 'running' || state.mode === 'stopwatch') return null;
  return state.startedAt + state.duration - state.elapsed;
}

function finish(state, time) {
  const elapsed = elapsedAt(state, time);
  const recordsFocus = state.mode !== 'pomodoro' || state.phase === 'focus';
  let records = state.records;
  let finishedRecordId = null;
  if (recordsFocus) {
    const record = { id: Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join(''), day: localDay(time), endedAt: time, elapsed, mode: state.mode, note: '' };
    records = [record, ...records];
    finishedRecordId = record.id;
  }
  const cycle = state.mode === 'pomodoro' && state.phase === 'focus' ? state.cycle + 1 : state.cycle;
  return { ...state, records, finishedRecordId, cycle, status: 'finished', startedAt: null, elapsed };
}

export function settle(state, now) {
  const end = deadline(state);
  return end !== null && now >= end ? finish(state, end) : state;
}

function start(state, now) {
  return { ...state, status: 'running', startedAt: now, elapsed: 0, duration: durationFor(state), finishedRecordId: null };
}

export function updateTimer(state, message, now) {
  const active = state.status === 'running' || state.status === 'paused';
  switch (message.type) {
    case 'mode':
      if (active || state.mode === message.mode || !Object.hasOwn(MODE_LABEL, message.mode)) return state;
      return { ...state, mode: message.mode, phase: 'focus', cycle: 0, status: 'ready', startedAt: null, elapsed: 0, duration: 0, finishedRecordId: null };
    case 'start':
      return state.status === 'ready' ? start(state, now) : state;
    case 'pause':
      if (state.status !== 'running') return state;
      return { ...state, status: 'paused', startedAt: null, elapsed: elapsedAt(state, now) };
    case 'resume':
      return state.status === 'paused' ? { ...state, status: 'running', startedAt: now } : state;
    case 'reset':
      return active ? { ...state, status: 'ready', startedAt: null, elapsed: 0, duration: 0 } : state;
    case 'finish':
      return active && state.mode === 'stopwatch' ? finish(state, now) : state;
    case 'note': {
      const record = state.records.find(entry => entry.id === message.id);
      if (!canAddNote(record) || typeof message.note !== 'string' || message.note.length > NOTE_LIMIT) {
        throw new Error('这条备注无法保存');
      }
      const note = message.note.trim();
      if (note === record.note) return state;
      return { ...state, records: state.records.map(entry => entry.id === record.id ? { ...entry, note } : entry) };
    }
    case 'next': {
      if (state.status !== 'finished') return state;
      if (state.mode !== 'pomodoro') return start(state, now);
      const cycle = state.phase === 'long' ? 0 : state.cycle;
      return start({ ...state, phase: nextPhase(state), cycle }, now);
    }
    case 'settings': {
      const settings = message.settings;
      if (!settings || !MINUTE_FIELDS.every(field => Number.isInteger(settings[field]) && settings[field] >= 1 && settings[field] <= 1440)) return state;
      if (typeof settings.sound !== 'boolean' || typeof settings.notifications !== 'boolean') return state;
      const { focus, short, long, countdown, sound, notifications } = settings;
      return { ...state, settings: { focus, short, long, countdown, sound, notifications } };
    }
    default:
      return state;
  }
}

export function timerDigits(state, now) {
  const unit = state.status === 'ready' ? durationFor(state) : state.duration;
  const elapsed = elapsedAt(state, now);
  const seconds = state.mode === 'stopwatch' ? Math.floor(elapsed / 1000) : Math.ceil((unit - elapsed) / 1000);
  const pair = (value) => `${value}`.padStart(2, '0');
  const minutes = pair(Math.floor(seconds / 60) % 60);
  const end = pair(seconds % 60);
  return unit >= 60 * MINUTE || seconds >= 3600 ? `${pair(Math.floor(seconds / 3600))}:${minutes}:${end}` : `${minutes}:${end}`;
}
