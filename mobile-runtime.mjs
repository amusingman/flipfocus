import { deadline, settle, STORAGE_KEY, updateTimer, upgradeState } from './timer-state.mjs';

const localKey = `${STORAGE_KEY}-mobile`;
let audio;

export function enableAudio() {
  const Context = window.AudioContext ?? window.webkitAudioContext;
  if (!Context) return;
  try {
    audio ??= new Context();
    if (audio.state !== 'running') void audio.resume().catch(() => {});
  } catch (error) {
    console.debug('提示音初始化失败', error);
  }
}

function playChime() {
  if (audio?.state !== 'running') return;
  const start = audio.currentTime + 0.02;
  for (const [offset, frequency] of [[0, 523.25], [.18, 659.25], [.37, 783.99]]) {
    const time = start + offset;
    const tone = audio.createOscillator();
    const gain = audio.createGain();
    tone.frequency.value = frequency;
    gain.gain.setValueAtTime(0.001, time);
    gain.gain.exponentialRampToValueAtTime(0.2, time + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.65);
    tone.connect(gain).connect(audio.destination);
    tone.start(time);
    tone.stop(time + 0.65);
  }
}

export function connectTimer(onState) {
  let displayed;

  function publish(serialized, state) {
    if (serialized === displayed) return;
    displayed = serialized;
    onState(state);
  }

  function transact(type, data) {
    const existing = localStorage.getItem(localKey);
    const stored = existing ? JSON.parse(existing) : null;
    const current = upgradeState(stored);
    const now = Date.now();
    const settled = settle(current, now);
    const state = updateTimer(settled, { type, ...data }, now);
    const serialized = state === stored ? existing : JSON.stringify(state);
    if (serialized !== existing) localStorage.setItem(localKey, serialized);
    publish(serialized, state);
    if (settled !== current && settled.settings.sound && !document.hidden && now - deadline(current) < 10000) playChime();
    return state;
  }

  window.addEventListener('storage', event => {
    if (event.key !== localKey || !event.newValue) return;
    const latest = localStorage.getItem(localKey);
    if (latest) publish(latest, upgradeState(JSON.parse(latest)));
  });

  return async (type, data) => {
    const perform = () => transact(type, data);
    return navigator.locks ? navigator.locks.request(localKey, perform) : perform();
  };
}

export function immersiveControls(app) {
  const controls = [...app.querySelectorAll('.chrome-ui')];
  const buttonLabel = document.getElementById('fullscreen-label');
  let hideAfter;
  let wakeLock;
  let acquiring = false;
  let nativeFullscreen = false;

  const active = () => app.classList.contains('immersive');
  const shouldKeepAwake = () => active() && app.dataset.status === 'running' && !document.hidden;

  async function syncWakeLock() {
    if (!shouldKeepAwake()) {
      if (wakeLock && !wakeLock.released) await wakeLock.release().catch(() => {});
      return;
    }
    if (!navigator.wakeLock || acquiring || (wakeLock && !wakeLock.released)) return;
    acquiring = true;
    try {
      wakeLock = await navigator.wakeLock.request('screen');
      if (!shouldKeepAwake()) await wakeLock.release();
    } catch (error) {
      console.debug('屏幕常亮不可用', error);
    } finally {
      acquiring = false;
    }
  }

  function showControls() {
    app.classList.remove('distraction-free');
    controls.forEach(control => { control.inert = false; });
  }

  function reveal() {
    if (!active()) return;
    clearTimeout(hideAfter);
    showControls();
    hideAfter = setTimeout(() => {
      if (document.activeElement?.matches(':focus-visible') && document.activeElement.closest('.chrome-ui')) {
        reveal();
        return;
      }
      app.classList.add('distraction-free');
      controls.forEach(control => { control.inert = true; });
    }, 2300);
  }

  function restorePage() {
    clearTimeout(hideAfter);
    app.classList.remove('immersive');
    document.body.classList.remove('immersive-page');
    buttonLabel.textContent = '沉浸';
    showControls();
    void syncWakeLock();
  }

  async function exit() {
    if (!active()) return;
    if (document.fullscreenElement === app) await document.exitFullscreen().catch(() => {});
    restorePage();
  }

  async function toggle() {
    if (active()) return exit();
    app.classList.add('immersive');
    document.body.classList.add('immersive-page');
    buttonLabel.textContent = '退出沉浸';
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    reveal();
    if (document.fullscreenEnabled && app.requestFullscreen) {
      // The viewport layout remains usable in browsers that reject element fullscreen.
      await app.requestFullscreen().catch(() => {});
    }
    void syncWakeLock();
  }

  document.addEventListener('fullscreenchange', () => {
    if (document.fullscreenElement === app) nativeFullscreen = true;
    else if (nativeFullscreen) {
      nativeFullscreen = false;
      restorePage();
    }
  });
  document.addEventListener('visibilitychange', () => { void syncWakeLock(); });
  app.addEventListener('pointerdown', reveal);
  app.addEventListener('pointermove', reveal);
  return { toggle, exit, reveal, syncWakeLock };
}

export function registerOfflineSupport() {
  if ('serviceWorker' in navigator) {
    void navigator.serviceWorker.register('./sw.js').catch(error => console.debug('离线缓存不可用', error));
  }
}
