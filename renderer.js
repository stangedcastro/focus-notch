const ICON = {
  play: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 5h3.2v14H7zM13.8 5H17v14h-3.2z"/></svg>',
  reset: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>',
  done: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12.5l5.2 5.2L20 7"/></svg>',
  up: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 14l6-6 6 6"/></svg>',
  down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 10l6 6 6-6"/></svg>',
  edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/></svg>',
  close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
};
const MINUTE = 60;
const SIZE_KEYS = ['short', 'medium', 'long'];
const DEFAULT_PRESETS = {
  focus: { short: 15, medium: 30, long: 60 },
  break: { short: 5, medium: 10, long: 15 },
};
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const fmt = (seconds) => {
  const whole = Math.max(0, Math.ceil(seconds));
  return `${String(Math.floor(whole / 60)).padStart(2, '0')}:${String(whole % 60).padStart(2, '0')}`;
};
const $ = (selector) => document.querySelector(selector);
const normalizeSize = (value, fallback = 'medium') => (SIZE_KEYS.includes(value) ? value : fallback);
const normalizePresets = (raw) => ({
  focus: { ...DEFAULT_PRESETS.focus, ...(raw?.focus || {}) },
  break: { ...DEFAULT_PRESETS.break, ...(raw?.break || {}) },
});
const sizeLabel = (size) => ({ short: 'S', medium: 'M', long: 'L' }[size] || 'M');

const island = $('#island');
const pill = $('#pill');
const pillName = $('#pillName');
const pillTime = $('#pillTime');
const timerTask = $('#timerTask');
const clockSlot = $('#clockSlot');
const timerNote = $('#timerNote');
const playButton = $('#playButton');
const resetButton = $('#resetButton');
const notice = $('#notice');
const views = {
  timer: $('#viewTimer'), tasks: $('#viewTasks'),
  create: $('#viewCreate'), settings: $('#viewSettings'), shortcut: $('#viewShortcut'),
};

let settings = {
  focusMin: 30, breakMin: 5, focusSize: 'medium', breakSize: 'short',
  presets: normalizePresets(DEFAULT_PRESETS),
  launchAtLogin: false, trayIcon: true, sound: true, vignette: true, shortcut: 'Alt+Space',
};
let tasks = [];
let armedTaskId = null;
let stats = { sessions: 0, minutes: 0, day: '', daySessions: 0 };
let state = {
  screen: 'timer', expanded: true, mode: 'focus', remaining: 1800, running: false,
  deadline: 0, sessionId: null, sessionTaskId: null, sessionDurationMinutes: 30, startedAt: 0,
  completion: null, completionSaved: true, completionBusy: false,
  durationEditing: false, durationDraft: '', createSize: 'medium', createDraft: '', creating: false,
  editingTaskId: null, editDraft: '', editSize: 'medium',
  shortcutCapture: false, shortcutCandidate: '', shortcutPrevious: '',
};
let settingsQueue = Promise.resolve();
let taskQueue = Promise.resolve();
const pendingSettings = {};
let finishingKey = null;
let mouseIgnored = true;
let taskWriteBusy = false;
let completionEffectsSent = false;
let shortcutCaptureRequest = 0;
let durationDrag = null;
let durationDragBusy = false;
let windowDrag = null;
let lastPointerPosition = { x:0, y:0 };

// Task OS cards live on the server; Notch shows them as `tos:<id>` rows above its own Inbox.
const TOS = 'tos:';
let remote = { online: false, tasks: [] };
let extraRemote = [];
const isRemote = (id) => typeof id === 'string' && id.startsWith(TOS);
const remoteMinutes = (task) => clamp(Math.round(task.est || 30), 5, 60);
function toNotch(card) {
  return { id: TOS + card.id, title: card.tx, estimate: 1, done: 0, archived: false, size: 'medium', remote: true, est: card.est || 0, focusMin: card.focus_min || 0 };
}
function remoteTasks() {
  const today = (remote.tasks || []).map(toNotch);
  return [...today, ...extraRemote.filter((task) => !today.some((item) => item.id === task.id))];
}
function activeTasks() { return tasks.filter((task) => !task.archived); }
function listTasks() { return [...remoteTasks(), ...activeTasks()]; }
function selectedTask() { return listTasks().find((task) => task.id === armedTaskId) || null; }
function durationSeconds(mode = state.mode) { return settings[mode === 'focus' ? 'focusMin' : 'breakMin'] * MINUTE; }
function currentRemaining() { return state.running ? Math.max(0, Math.ceil((state.deadline - Date.now()) / 1000)) : state.remaining; }
function exactRemaining() { return state.running ? Math.max(0, (state.deadline - Date.now()) / 1000) : state.remaining; }
function showNotice(message, error = false) {
  notice.textContent = message || '';
  notice.title = message || '';
  notice.hidden = !message;
  notice.classList.toggle('error', error);
}
function activeControlEditable() {
  const el = document.activeElement;
  return !!el && (el.matches('input,textarea,select,[contenteditable="true"]') || el.closest('[contenteditable="true"]'));
}
function screenBusy() { return state.completionBusy; }
function modeCue() {
  if (state.completion) return state.completion === 'focus' ? 'Session complete' : 'Back to focus';
  if (state.mode === 'break') return 'Take a break';
  return selectedTask()?.title || 'Choose a task';
}
function taskSummary(task) {
  return `${task.done} / ${task.estimate}`;
}
function formatShortcut(value) {
  return String(value || '').split('+').map((part) => ({
    Alt: '⌥', Option: '⌥', Ctrl: '⌃', Control: '⌃', Command: '⌘', Cmd: '⌘',
    CommandOrControl: navigator.platform.includes('Mac') ? '⌘' : 'Ctrl',
    CmdOrCtrl: navigator.platform.includes('Mac') ? '⌘' : 'Ctrl',
    Shift: '⇧', Space: 'Space', Enter: '↩', Escape: 'Esc', Backspace: '⌫', Delete: '⌦',
  }[part] || part)).join(' ');
}

function setExpanded(expanded) {
  state.expanded = !!expanded;
  island.classList.toggle('expanded', state.expanded);
  if (!state.expanded) {
    if (state.shortcutCapture) stopShortcutCapture(false);
    state.screen = 'timer';
    Object.entries(views).forEach(([name, element]) => element.classList.toggle('active', name === 'timer'));
    island.style.setProperty('--view-w', '312px');
    island.style.setProperty('--view-h', '103px');
  }
  render();
}

function setScreen(screen) {
  if (!views[screen]) return;
  if (state.shortcutCapture && screen !== 'shortcut') stopShortcutCapture(false);
  state.screen = screen;
  state.expanded = true;
  island.classList.add('expanded');
  Object.entries(views).forEach(([name, element]) => element.classList.toggle('active', name === screen));
  island.style.setProperty('--view-w', screen === 'timer' ? '312px' : '332px');
  island.style.setProperty('--view-h', screen === 'timer' ? '103px' : screen === 'settings' ? '280px' : '250px');
  render();
  if (screen === 'shortcut') startShortcutCapture();
}

function cancelFocusInitiation() { window.notch.initiateFocus?.(null); }

function setMode(mode) {
  if (!['focus', 'break'].includes(mode) || state.running || state.completionBusy || (state.completion && !state.completionSaved)) return;
  if (mode === state.mode && !state.completion) return;
  cancelFocusInitiation();
  state.mode = mode;
  state.completion = null;
  state.completionSaved = true;
  state.remaining = durationSeconds();
  state.sessionId = null;
  state.sessionTaskId = null;
  state.sessionDurationMinutes = settings[mode === 'focus' ? 'focusMin' : 'breakMin'];
  state.startedAt = 0;
  state.durationEditing = false;
  completionEffectsSent = false;
  finishingKey = null;
  render();
}

function resetTimer() {
  if (state.completionBusy) return;
  cancelFocusInitiation();
  state.running = false;
  state.deadline = 0;
  state.remaining = durationSeconds();
  state.sessionId = null;
  state.sessionTaskId = null;
  state.sessionDurationMinutes = settings[state.mode === 'focus' ? 'focusMin' : 'breakMin'];
  state.startedAt = 0;
  state.completion = null;
  state.completionSaved = true;
  completionEffectsSent = false;
  state.durationEditing = false;
  finishingKey = null;
  render();
}

function startTimer() {
  if (taskWriteBusy || durationDrag || durationDragBusy) return;
  if (state.completion) { continueFromCompletion(); return; }
  if (state.completionBusy) return;
  if (state.remaining <= 0) state.remaining = durationSeconds();
  const createsSession = !state.sessionId;
  if (createsSession) {
    state.sessionId = crypto.randomUUID();
    state.sessionTaskId = state.mode === 'focus' ? armedTaskId : null;
    state.sessionDurationMinutes = settings[state.mode === 'focus' ? 'focusMin' : 'breakMin'];
    state.startedAt = Date.now();
    completionEffectsSent = false;
  }
  state.running = true;
  state.deadline = Date.now() + state.remaining * 1000;
  state.screen = 'timer';
  setExpanded(false);
  if (createsSession && state.mode === 'focus') window.notch.initiateFocus?.(state.sessionId);
}

function pauseTimer() {
  if (!state.running) return;
  cancelFocusInitiation();
  state.remaining = exactRemaining();
  state.running = false;
  state.deadline = 0;
  render();
}

function toggleTimer() { if (state.running) pauseTimer(); else startTimer(); }

async function finishTimer(natural = false) {
  if (!state.running || state.completionBusy) return;
  cancelFocusInitiation();
  state.remaining = natural ? 0 : exactRemaining();
  state.running = false;
  state.deadline = 0;
  state.completion = state.mode;
  state.completionSaved = false;
  state.completionBusy = true;
  state.expanded = true;
  setScreen('timer');
  island.classList.add('finished');
  island.classList.remove('running');
  setTimeout(() => island.classList.remove('finished'), 2100);
  render();
  const key = state.sessionId || crypto.randomUUID();
  if (finishingKey === key) return;
  finishingKey = key;
  const elapsedMinutes = natural ? state.sessionDurationMinutes : Math.floor(Math.max(0, (state.sessionDurationMinutes * MINUTE - state.remaining) / MINUTE));
  try {
    const result = await window.notch.complete({ mode: state.mode, minutes: elapsedMinutes, taskId: state.sessionTaskId || undefined, sessionId: key, startedAt: state.startedAt || undefined });
    if (result?.tasks) mergeTasks(result.tasks);
    if (result?.stats) stats = { ...stats, ...result.stats };
    if (!result?.duplicate && !completionEffectsSent) {
      completionEffectsSent = true;
      window.notch.notify({ title: state.completion === 'focus' ? 'Focus session complete' : 'Break complete', body: 'Your session has been saved.' });
      window.notch.celebrate({ mode: state.completion });
    }
    state.completionSaved = true;
    state.completionBusy = false;
    showNotice('');
  } catch (error) {
    state.completionBusy = false;
    state.completionSaved = false;
    showNotice('Could not save session · press check to retry', true);
  }
  render();
}

async function retryCompletion() {
  if (state.completionBusy || state.completionSaved || !state.completion) return;
  state.completionBusy = true;
  render();
  const key = state.sessionId || finishingKey || crypto.randomUUID();
  try {
    const elapsedMinutes = Math.floor(Math.max(0, (state.sessionDurationMinutes * MINUTE - state.remaining) / MINUTE));
    const result = await window.notch.complete({ mode: state.completion, minutes: elapsedMinutes, taskId: state.sessionTaskId || undefined, sessionId: key, startedAt: state.startedAt || undefined });
    if (result?.tasks) mergeTasks(result.tasks);
    if (result?.stats) stats = { ...stats, ...result.stats };
    if (!result?.duplicate && !completionEffectsSent) {
      completionEffectsSent = true;
      window.notch.notify({ title: state.completion === 'focus' ? 'Focus session complete' : 'Break complete', body: 'Your session has been saved.' });
      window.notch.celebrate({ mode: state.completion });
    }
    state.completionSaved = true;
    state.completionBusy = false;
    showNotice('');
  } catch {
    state.completionBusy = false;
    showNotice('Could not save session · press check to retry', true);
  }
  render();
}

function continueFromCompletion() {
  if (!state.completionSaved || state.completionBusy) return;
  if (state.completion === 'focus') {
    state.mode = 'break';
    state.remaining = durationSeconds('break');
  } else {
    state.mode = 'focus';
    state.remaining = durationSeconds('focus');
  }
  state.completion = null;
  state.sessionId = null;
  state.sessionTaskId = null;
  state.sessionDurationMinutes = settings[state.mode === 'focus' ? 'focusMin' : 'breakMin'];
  state.startedAt = 0;
  state.completionSaved = true;
  completionEffectsSent = false;
  finishingKey = null;
  showNotice('');
  setScreen('timer');
  startTimer();
}

function rearmAfterEdit() {
  if (state.running) return;
  state.remaining = durationSeconds();
  state.sessionId = null;
  state.sessionTaskId = null;
  state.sessionDurationMinutes = settings[state.mode === 'focus' ? 'focusMin' : 'breakMin'];
  state.startedAt = 0;
  state.completion = null;
  state.completionSaved = true;
  completionEffectsSent = false;
  finishingKey = null;
}

function mergeTasks(saved) {
  const byId = new Map((saved || []).map((task) => [task.id, task]));
  tasks = tasks.map((task) => {
    const server = byId.get(task.id);
    return server ? { ...task, ...server, done: Math.max(task.done, server.done) } : task;
  });
  for (const task of saved || []) if (!tasks.some((item) => item.id === task.id)) tasks.push(task);
}

function persistTasks(nextTasks, nextArmed) {
  const snapshot = nextTasks.map(({ id, title, estimate, done, archived, size }) => ({
    id, title, estimate, done, archived, size: normalizeSize(size, 'medium'),
  }));
  const request = taskQueue.then(() => window.notch.saveTasks(snapshot, nextArmed));
  taskQueue = request.catch(() => undefined);
  return request;
}

function activeSizeKey(mode = state.mode) {
  return mode === 'focus' ? 'focusSize' : 'breakSize';
}

function applySize(size, mode = state.mode) {
  const key = normalizeSize(size, mode === 'focus' ? 'medium' : 'short');
  const minutes = settings.presets[mode][key];
  const sizeField = mode === 'focus' ? 'focusSize' : 'breakSize';
  const minField = mode === 'focus' ? 'focusMin' : 'breakMin';
  return { [sizeField]: key, [minField]: minutes };
}

function cyclePreset(direction) {
  if (!durationGestureAllowed()) return;
  const sizeField = activeSizeKey();
  const current = normalizeSize(settings[sizeField], state.mode === 'focus' ? 'medium' : 'short');
  const index = SIZE_KEYS.indexOf(current);
  const next = SIZE_KEYS[(index + (direction > 0 ? 1 : -1) + SIZE_KEYS.length) % SIZE_KEYS.length];
  const patch = applySize(next);
  Object.assign(pendingSettings, patch);
  enqueueSetting(patch, patch, () => {
    if (!state.running && !state.completion) rearmAfterEdit();
  });
}

function enqueueSetting(patch, optimistic = {}, onAccepted = null) {
  const request = settingsQueue.then(async () => {
    try {
      const accepted = await window.notch.saveSettings(patch);
      for (const key of Object.keys(patch)) settings[key] = accepted[key];
      for (const key of Object.keys(patch)) if (pendingSettings[key] === optimistic[key]) delete pendingSettings[key];
      showNotice('');
      onAccepted?.();
      render();
      return true;
    } catch (error) {
      for (const key of Object.keys(patch)) if (pendingSettings[key] === optimistic[key]) delete pendingSettings[key];
      showNotice(error?.message || 'Could not save setting', true);
      render();
      return false;
    }
  });
  settingsQueue = request.then(() => undefined, () => undefined);
  return request;
}

async function chooseTask(id) {
  if (state.running || state.completionBusy || taskWriteBusy || (state.completion && !state.completionSaved)) return;
  taskWriteBusy = true;
  renderTaskList();
  try {
    const result = await persistTasks(tasks, id);
    if (result?.tasks) mergeTasks(result.tasks);
    armedTaskId = result?.armedTaskId ?? id;
    rearmAfterEdit();
    showNotice('');
    setScreen('timer');
  } catch (error) {
    showNotice(error?.message || 'Could not save task selection', true);
  } finally { taskWriteBusy = false; renderTaskList(); }
}

async function playTask(id) {
  if (state.running || state.completionBusy || taskWriteBusy || (state.completion && !state.completionSaved)) return false;
  const task = listTasks().find((item) => item.id === id);
  if (!task) return false;
  taskWriteBusy = true;
  renderTaskList();
  try {
    const result = await persistTasks(tasks, id);
    if (result?.tasks) mergeTasks(result.tasks);
    armedTaskId = result?.armedTaskId ?? id;
    const patch = task.remote ? { focusMin: remoteMinutes(task) } : applySize(task.size || 'medium', 'focus');
    Object.assign(pendingSettings, patch);
    const saved = await enqueueSetting(patch, patch);
    if (!saved) throw new Error('Could not set focus length');
    cancelFocusInitiation();
    state.mode = 'focus';
    state.completion = null;
    state.completionSaved = true;
    rearmAfterEdit();
    showNotice('');
    setScreen('timer');
    return true;
  } catch (error) {
    showNotice(error?.message || 'Could not arm task', true);
    return false;
  } finally { taskWriteBusy = false; render(); }
}

async function markRemoteDone(id) {
  if (taskWriteBusy || !isRemote(id)) return;
  taskWriteBusy = true;
  render();
  try {
    remote = await window.notch.taskosDone(id.slice(TOS.length));
    extraRemote = extraRemote.filter((task) => task.id !== id);
    if (armedTaskId === id) { armedTaskId = null; await persistTasks(tasks, null).catch(() => {}); }
    showNotice('');
  } catch (error) {
    showNotice(error?.message?.includes('fetch') ? 'Task OS is offline · try again' : error?.message || 'Could not mark done', true);
  } finally { taskWriteBusy = false; render(); }
}

function remoteRow(task) {
  const item = document.createElement('div');
  item.className = 'task-item is-remote';
  item.classList.toggle('is-armed', task.id === armedTaskId);
  item.dataset.taskId = task.id;
  const row = document.createElement('div');
  row.className = 'row task-row';
  const main = document.createElement('button');
  main.type = 'button';
  main.className = 'task-main';
  main.disabled = state.running || taskWriteBusy;
  main.setAttribute('aria-label', `${task.title}, ${remoteMinutes(task)}m`);
  const check = document.createElement('span'); check.className = 'task-check';
  const title = document.createElement('span'); title.className = 'row-title'; title.textContent = task.title; title.title = task.title;
  main.append(check, title);
  main.addEventListener('click', () => playTask(task.id));
  const meta = document.createElement('small');
  meta.className = 'row-meta';
  meta.textContent = task.focusMin ? `${task.focusMin}/${task.est}m` : `${task.est || remoteMinutes(task)}m`;
  meta.title = task.focusMin ? `${task.focusMin} min focused of ${task.est} planned` : 'Planned';
  const tools = document.createElement('div');
  tools.className = 'task-tools';
  const done = iconButton('done', ICON.done, 'Mark done in Task OS');
  const play = iconButton('play', ICON.play, 'Play');
  done.disabled = taskWriteBusy || (state.running && state.sessionTaskId === task.id);
  play.disabled = state.running || taskWriteBusy;
  done.addEventListener('click', (event) => { event.stopPropagation(); markRemoteDone(task.id); });
  play.addEventListener('click', (event) => { event.stopPropagation(); playTask(task.id); });
  tools.append(done, play);
  row.append(main, meta, tools);
  item.append(row);
  return item;
}

function iconButton(action, svg, label, extraClass = '') {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `task-tool${extraClass ? ` ${extraClass}` : ''}`;
  button.dataset.taskAction = action;
  button.setAttribute('aria-label', label);
  button.title = label;
  button.innerHTML = svg;
  return button;
}

async function reorderTask(id, direction) {
  if (taskWriteBusy || state.running || state.completionBusy) return;
  const active = activeTasks();
  const index = active.findIndex((task) => task.id === id);
  const swap = index + direction;
  if (index < 0 || swap < 0 || swap >= active.length) return;
  const from = tasks.findIndex((task) => task.id === active[index].id);
  const to = tasks.findIndex((task) => task.id === active[swap].id);
  if (from < 0 || to < 0) return;
  const next = tasks.slice();
  [next[from], next[to]] = [next[to], next[from]];
  taskWriteBusy = true;
  renderTaskList();
  try {
    const result = await persistTasks(next, armedTaskId);
    if (result?.tasks) mergeTasks(result.tasks);
    else tasks = next;
    showNotice('');
  } catch (error) {
    showNotice(error?.message || 'Could not reorder task', true);
  } finally { taskWriteBusy = false; render(); }
}

async function deleteTask(id) {
  if (taskWriteBusy || state.running || state.completionBusy) return;
  const next = tasks.map((task) => (task.id === id ? { ...task, archived: true } : task));
  const nextArmed = armedTaskId === id ? null : armedTaskId;
  if (state.editingTaskId === id) {
    state.editingTaskId = null;
    state.editDraft = '';
    state.editSize = 'medium';
  }
  taskWriteBusy = true;
  renderTaskList();
  try {
    const result = await persistTasks(next, nextArmed);
    if (result?.tasks) mergeTasks(result.tasks);
    else tasks = next;
    if (result && 'armedTaskId' in result) armedTaskId = result.armedTaskId;
    else armedTaskId = nextArmed;
    showNotice('');
  } catch (error) {
    showNotice(error?.message || 'Could not delete task', true);
  } finally { taskWriteBusy = false; render(); }
}

function beginEditTask(id) {
  if (state.running || state.completionBusy || taskWriteBusy) return;
  const task = tasks.find((item) => item.id === id && !item.archived);
  if (!task) return;
  state.editingTaskId = id;
  state.editDraft = task.title;
  state.editSize = normalizeSize(task.size, 'medium');
  render();
  requestAnimationFrame(() => {
    const input = $(`#task-edit-${id}`);
    if (!input) return;
    input.focus({ preventScroll: true });
    input.select();
  });
}

function cancelEditTask() {
  state.editingTaskId = null;
  state.editDraft = '';
  state.editSize = 'medium';
  render();
}

async function saveEditTask() {
  if (!state.editingTaskId || taskWriteBusy || state.running || state.completionBusy) return;
  const id = state.editingTaskId;
  const title = state.editDraft.trim();
  if (!title || title.length > 120) {
    showNotice('Name needs 1–120 characters', true);
    $(`#task-edit-${id}`)?.focus({ preventScroll: true });
    return;
  }
  const size = normalizeSize(state.editSize, 'medium');
  const next = tasks.map((task) => (task.id === id ? { ...task, title, size } : task));
  taskWriteBusy = true;
  try {
    const result = await persistTasks(next, armedTaskId);
    if (result?.tasks) mergeTasks(result.tasks);
    else tasks = next;
    state.editingTaskId = null;
    state.editDraft = '';
    state.editSize = 'medium';
    showNotice('');
  } catch (error) {
    showNotice(error?.message || 'Could not save task', true);
  } finally { taskWriteBusy = false; render(); }
}

function renderComposeRow(list) {
  if (!state.creating) return;
  const item = document.createElement('div');
  item.className = 'task-item is-compose';
  const panel = document.createElement('div');
  panel.className = 'task-compose';
  const input = document.createElement('input');
  input.className = 'field task-compose-input';
  input.id = 'task-compose-input';
  input.maxLength = 120;
  input.value = state.createDraft;
  input.setAttribute('aria-label', 'Task name');
  input.placeholder = '';
  input.addEventListener('input', (event) => { state.createDraft = event.target.value; });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') { event.preventDefault(); submitTask(); }
    if (event.key === 'Escape') { event.preventDefault(); cancelCreate(); }
  });
  const bar = document.createElement('div');
  bar.className = 'task-compose-bar';
  const sizes = document.createElement('div');
  sizes.className = 'task-compose-sizes';
  SIZE_KEYS.forEach((key) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.textContent = sizeLabel(key);
    chip.setAttribute('aria-label', key);
    chip.setAttribute('aria-pressed', String(state.createSize === key));
    chip.addEventListener('click', () => {
      state.createSize = key;
      renderTaskList();
      $('#task-compose-input')?.focus({ preventScroll: true });
    });
    sizes.append(chip);
  });
  const save = iconButton('save', ICON.done, 'Save');
  const cancel = iconButton('cancel', ICON.close, 'Cancel');
  save.disabled = !state.createDraft.trim() || taskWriteBusy;
  cancel.disabled = taskWriteBusy;
  save.addEventListener('click', () => submitTask());
  cancel.addEventListener('click', () => cancelCreate());
  bar.append(sizes, save, cancel);
  panel.append(input, bar);
  item.append(panel);
  list.prepend(item);
}

function renderTaskList() {
  const list = $('#taskList');
  const active = activeTasks();
  const today = remoteTasks();
  list.replaceChildren();
  renderComposeRow(list);
  today.forEach((task) => list.append(remoteRow(task)));
  if (today.length && active.length) {
    const sep = document.createElement('div');
    sep.className = 'task-sep';
    sep.textContent = 'Inbox';
    list.append(sep);
  }
  active.forEach((task, index) => {
    const size = normalizeSize(task.size, 'medium');
    const minutes = settings.presets?.focus?.[size] ?? DEFAULT_PRESETS.focus[size];
    const editing = state.editingTaskId === task.id;
    const item = document.createElement('div');
    item.className = 'task-item';
    item.classList.toggle('is-armed', task.id === armedTaskId);
    item.classList.toggle('is-editing', editing);
    item.dataset.taskId = task.id;

    const row = document.createElement('div');
    row.className = 'row task-row';

    const main = document.createElement('button');
    main.type = 'button';
    main.className = 'task-main';
    main.disabled = state.running || taskWriteBusy || editing;
    main.setAttribute('aria-label', `${task.title}, ${minutes}m`);
    const check = document.createElement('span'); check.className = 'task-check';
    const title = document.createElement('span'); title.className = 'row-title'; title.textContent = task.title;
    title.title = task.title;
    main.append(check, title);
    main.addEventListener('click', () => playTask(task.id));

    const meta = document.createElement('small');
    meta.className = 'row-meta';
    meta.textContent = `${minutes}m`;

    const tools = document.createElement('div');
    tools.className = 'task-tools';
    const up = iconButton('up', ICON.up, 'Move up');
    const down = iconButton('down', ICON.down, 'Move down');
    const edit = iconButton('edit', ICON.edit, 'Edit');
    const trash = iconButton('trash', ICON.trash, 'Delete', 'danger');
    const play = iconButton('play', ICON.play, 'Play');
    up.disabled = index === 0 || state.running || taskWriteBusy || editing;
    down.disabled = index === active.length - 1 || state.running || taskWriteBusy || editing;
    edit.disabled = state.running || taskWriteBusy;
    trash.disabled = state.running || taskWriteBusy || editing;
    play.disabled = state.running || taskWriteBusy || editing;
    up.addEventListener('click', (event) => { event.stopPropagation(); reorderTask(task.id, -1); });
    down.addEventListener('click', (event) => { event.stopPropagation(); reorderTask(task.id, 1); });
    edit.addEventListener('click', (event) => {
      event.stopPropagation();
      if (editing) cancelEditTask();
      else beginEditTask(task.id);
    });
    trash.addEventListener('click', (event) => { event.stopPropagation(); deleteTask(task.id); });
    play.addEventListener('click', (event) => { event.stopPropagation(); playTask(task.id); });
    tools.append(up, down, edit, trash, play);

    row.append(main, meta, tools);
    item.append(row);

    if (editing) {
      const panel = document.createElement('div');
      panel.className = 'task-edit';
      const input = document.createElement('input');
      input.className = 'field task-edit-input';
      input.id = `task-edit-${task.id}`;
      input.maxLength = 120;
      input.value = state.editDraft;
      input.setAttribute('aria-label', 'Task name');
      input.addEventListener('input', (event) => { state.editDraft = event.target.value; });
      input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') { event.preventDefault(); saveEditTask(); }
        if (event.key === 'Escape') { event.preventDefault(); cancelEditTask(); }
      });
      const bar = document.createElement('div');
      bar.className = 'task-edit-bar';
      const sizes = document.createElement('div');
      sizes.className = 'task-edit-sizes';
      SIZE_KEYS.forEach((key) => {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.textContent = sizeLabel(key);
        chip.setAttribute('aria-label', key);
        chip.setAttribute('aria-pressed', String(state.editSize === key));
        chip.addEventListener('click', () => { state.editSize = key; renderTaskList(); $(`#task-edit-${task.id}`)?.focus({ preventScroll: true }); });
        sizes.append(chip);
      });
      const save = iconButton('save', ICON.done, 'Save');
      const cancel = iconButton('cancel', ICON.close, 'Cancel');
      save.addEventListener('click', () => saveEditTask());
      cancel.addEventListener('click', () => cancelEditTask());
      bar.append(sizes, save, cancel);
      panel.append(input, bar);
      item.append(panel);
    }

    list.append(item);
  });
  const empty = active.length === 0 && today.length === 0 && !state.creating;
  $('#emptyTasks').hidden = !empty;
  $('#emptyAdd').hidden = !empty;
  $('#taskFooter').hidden = empty;
  const parts = [];
  if (today.length || remote.online) parts.push(`${today.length} today`);
  if (active.length) parts.push(`${active.length} inbox`);
  if (!remote.online && today.length) parts.push('Task OS offline');
  $('#taskFooter').textContent = parts.join(' · ');
  $('#taskAdd').hidden = false;
  $('#taskAdd').disabled = state.creating || state.running || taskWriteBusy;
}

function setDurationInput(value) {
  state.durationDraft = value;
  const input = $('#durationInput');
  if (input && input !== document.activeElement) input.value = value;
}

function enterDurationEdit() {
  if (state.running || state.completion || state.completionBusy || durationDrag || durationDragBusy) return;
  state.durationEditing = true;
  state.durationDraft = String(settings[state.mode === 'focus' ? 'focusMin' : 'breakMin']);
  renderClock();
  const input = $('#durationInput'); input.focus({ preventScroll: true }); input.select();
}

function commitDuration() {
  if (!state.durationEditing) return;
  const key = state.mode === 'focus' ? 'focusMin' : 'breakMin';
  const value = Number(state.durationDraft);
  if (!Number.isInteger(value) || value < 1 || value > 90) { showNotice('Enter a whole number from 1 to 90', true); $('#durationInput')?.focus({ preventScroll: true }); return; }
  pendingSettings[key] = value;
  enqueueSetting({ [key]: value }, { [key]: value }, () => {
    state.durationEditing = false;
    rearmAfterEdit();
    showNotice('');
  });
}

function cancelDuration() { state.durationEditing = false; showNotice(''); render(); }

function renderClock() {
  const key = state.mode === 'focus' ? 'focusMin' : 'breakMin';
  const adjustable = !state.running && !state.completion && !state.completionBusy && !state.durationEditing && !durationDrag && !durationDragBusy && pendingSettings[key] === undefined;
  clockSlot.dataset.adjustable = String(adjustable);
  const size = normalizeSize(settings[activeSizeKey()], state.mode === 'focus' ? 'medium' : 'short');
  clockSlot.title = adjustable ? `Scroll ${size} · short/medium/long · click to type` : '';
  const slot = clockSlot;
  if (state.durationEditing) {
    timerNote.hidden = true;
    timerNote.classList.remove('adjust-hint');
    if (!$('#durationInput')) {
      slot.replaceChildren();
      const input = document.createElement('input');
      input.className = 'clock-edit'; input.id = 'durationInput'; input.type = 'number';
      input.min = '1'; input.max = '90'; input.step = '1'; input.inputMode = 'numeric'; input.setAttribute('aria-label', 'Timer duration in minutes');
      input.value = state.durationDraft;
      input.addEventListener('input', () => setDurationInput(input.value));
      input.addEventListener('blur', () => { if (state.durationEditing && input.value !== state.durationDraft) setDurationInput(input.value); });
      const unit = document.createElement('span'); unit.className = 'clock-unit'; unit.setAttribute('aria-hidden', 'true'); unit.textContent = 'min';
      slot.append(input, unit);
    }
    return;
  }
  const input = $('#durationInput');
  if (input) {
    const button = document.createElement('button'); button.className = 'clock-button'; button.id = 'clockButton'; button.type = 'button';
    slot.replaceChildren(button);
  }
  const button = $('#clockButton');
  if (!button) return;
  const scrubValue = durationDrag?.activated ? durationDrag.preview : durationDragBusy ? pendingSettings[key] : null;
  const displayed = scrubValue ? scrubValue * MINUTE : state.completion ? 0 : currentRemaining();
  button.textContent = fmt(displayed);
  button.disabled = state.running || !!state.completion || state.completionBusy;
  button.setAttribute('aria-label', scrubValue ? `${scrubValue} minutes` : state.running ? `${fmt(displayed)} remaining` : 'Edit duration');
  button.onclick = enterDurationEdit;
}

function durationKey() { return state.mode === 'focus' ? 'focusMin' : 'breakMin'; }

function requestDurationValue(value, preview = false) {
  const key = durationKey();
  if (!Number.isInteger(value) || value < 1 || value > 90 || state.running || state.completion || state.completionBusy || state.durationEditing || durationDrag || durationDragBusy || pendingSettings[key] !== undefined || value === settings[key]) return false;
  durationDragBusy = true;
  pendingSettings[key] = value;
  if (preview) {
    const button = $('#clockButton');
    if (button) button.textContent = fmt(value * MINUTE);
  }
  renderClock();
  const result = enqueueSetting({ [key]: value }, { [key]: value }, () => {
    rearmAfterEdit();
    showNotice('');
  });
  result.finally(() => {
    durationDragBusy = false;
    render();
  });
  return true;
}

function durationGestureAllowed() {
  const key = durationKey();
  return !state.running && !state.completion && !state.completionBusy && !state.durationEditing &&
    !durationDragBusy && pendingSettings[key] === undefined;
}

function finishDurationDrag(commit, event) {
  if (!durationDrag) return;
  const drag = durationDrag;
  durationDrag = null;
  document.documentElement.classList.remove('duration-dragging');
  try { if (clockSlot.hasPointerCapture(drag.pointerId)) clockSlot.releasePointerCapture(drag.pointerId); } catch {}
  updateMousePassthrough(event);
  if (commit && drag.activated) {
    suppressDurationClick = true;
    setTimeout(() => { suppressDurationClick = false; }, 500);
  }
  if (commit && drag.activated && drag.preview !== drag.startValue) {
    requestDurationValue(drag.preview, true);
  } else {
    render();
  }
}

function renderTimer() {
  const selected = selectedTask();
  timerTask.textContent = modeCue();
  timerTask.title = modeCue();
  timerTask.setAttribute('aria-label', state.mode === 'focus' ? `Choose task, ${modeCue()}` : 'Break');
  // After complete: allow task pick / reset. Block only while save in flight or running.
  timerTask.disabled = state.running || state.completionBusy;
  timerTask.style.color = state.completion ? 'var(--ink)' : state.mode === 'break' ? 'var(--break)' : selected ? 'var(--task-focus)' : 'var(--mid)';
  const activeMode = state.completion === 'focus' ? 'focus' : state.completion === 'break' ? 'break' : state.mode;
  document.querySelectorAll('.mode').forEach((button) => {
    button.classList.toggle('on', button.dataset.mode === activeMode);
    button.disabled = state.running || state.completionBusy || !!state.completion;
    button.setAttribute('aria-pressed', String(button.dataset.mode === activeMode));
    button.title = state.running ? 'Pause the session to change mode' : '';
  });
  renderClock();
  const complete = !!state.completion;
  const primary = $('#playButton');
  primary.innerHTML = complete ? state.completionSaved ? ICON.play : ICON.done : state.running ? ICON.pause : ICON.play;
  primary.disabled = state.completionBusy;
  primary.title = complete ? state.completionSaved ? (state.completion === 'focus' ? 'Start break' : 'Start focus') : 'Retry saving session' : state.running ? 'Pause timer' : 'Start timer';
  primary.setAttribute('aria-label', primary.title);
  primary.style.background = state.completion ? 'var(--done)' : 'var(--accent)';
  primary.onclick = complete ? state.completionSaved ? continueFromCompletion : retryCompletion : toggleTimer;
  const secondary = $('#resetButton');
  const doneable = complete && state.completion === 'focus' && state.completionSaved && isRemote(state.sessionTaskId) && remoteTasks().some((task) => task.id === state.sessionTaskId);
  secondary.hidden = false;
  secondary.disabled = state.completionBusy || (doneable && taskWriteBusy);
  secondary.title = state.running ? 'Finish early' : doneable ? 'Mark card done' : complete ? 'Reset' : 'Reset timer';
  secondary.setAttribute('aria-label', secondary.title);
  secondary.innerHTML = state.running || doneable ? ICON.done : ICON.reset;
  secondary.onclick = state.running ? () => finishTimer(false) : doneable ? () => markRemoteDone(state.sessionTaskId) : resetTimer;
  timerNote.classList.toggle('task-running-note', false);
  const paused = !state.running && state.remaining !== durationSeconds();
  const showAdjustHint = !complete && !state.running && !paused && !state.durationEditing && !durationDragBusy && !durationDrag && !state.completionBusy;
  if (complete) {
    const task = listTasks().find((item) => item.id === state.sessionTaskId);
    timerNote.textContent = state.completion === 'focus' && task?.remote ? 'Logged on the Task OS card · ✓ marks it done'
      : state.completion === 'focus' && task ? `${taskSummary(task)} sessions completed` : state.completion === 'focus' ? 'Focus complete' : 'Break complete';
  } else if (state.running) {
    timerNote.textContent = 'FINISH EARLY';
  } else {
    const size = normalizeSize(settings[activeSizeKey()], state.mode === 'focus' ? 'medium' : 'short');
    timerNote.textContent = paused ? 'PAUSED' : showAdjustHint ? `${size.toUpperCase()} · scroll to switch` : '';
  }
  timerNote.classList.toggle('completion-note', complete);
  timerNote.classList.toggle('adjust-hint', showAdjustHint && !state.running);
  timerNote.style.color = '';
  timerNote.hidden = !complete && !state.running && !paused && !showAdjustHint;
  $('#openMenu').disabled = state.completionBusy;
  $('#timerList').disabled = state.completionBusy || state.running;
  $('#timerAdd').disabled = state.completionBusy;
}

function renderSettings() {
  const presets = settings.presets || DEFAULT_PRESETS;
  $('#focusShortValue').textContent = `${presets.focus.short}m`;
  $('#focusMediumValue').textContent = `${presets.focus.medium}m`;
  $('#focusLongValue').textContent = `${presets.focus.long}m`;
  $('#breakShortValue').textContent = `${presets.break.short}m`;
  $('#breakMediumValue').textContent = `${presets.break.medium}m`;
  $('#breakLongValue').textContent = `${presets.break.long}m`;
  $('#shortcutValue').textContent = formatShortcut(settings.shortcut);
  document.querySelectorAll('[data-setting-toggle]').forEach((button) => {
    const key = button.dataset.settingToggle;
    button.setAttribute('aria-pressed', String(!!settings[key]));
    button.title = `${key}: ${settings[key] ? 'On' : 'Off'}`;
  });
}

function render() {
  island.classList.toggle('running', state.running);
  island.classList.toggle('break-mode', state.mode === 'break' || state.completion === 'break');
  island.classList.toggle('completed', !!state.completion);
  island.dataset.mode = state.mode;
  island.dataset.screen = state.screen;
  island.classList.toggle('expanded', state.expanded);
  island.classList.toggle('timer-open', state.expanded && state.screen === 'timer');
  $('.wrap').classList.toggle('timer-open', state.expanded && state.screen === 'timer');
  const name = state.running && state.mode === 'break' ? 'Take a break' : selectedTask()?.title || (state.mode === 'break' ? 'Take a break' : 'Focus');
  pillName.textContent = name;
  pillTime.textContent = fmt(currentRemaining());
  $('#pill').setAttribute('aria-label', `${name}, ${fmt(currentRemaining())}. Open timer`);
  $('#pill').disabled = state.expanded;
  $('#viewTimer').setAttribute('aria-hidden', String(!state.expanded || state.screen !== 'timer'));
  Object.entries(views).forEach(([screen, element]) => {
    const inactive = !state.expanded || screen !== state.screen;
    element.setAttribute('aria-hidden', String(inactive));
    element.inert = inactive;
  });
  $('#viewTasks').classList.toggle('empty', listTasks().length === 0 && !state.creating);
  $('#shortcutField').textContent = formatShortcut(state.shortcutCapture ? state.shortcutCandidate || state.shortcutPrevious : settings.shortcut);
  $('#shortcutField').setAttribute('aria-label', `Shortcut chord ${$('#shortcutField').textContent}`);
  renderTaskList();
  renderSettings();
  renderTimer();
  const vignetteOn = state.running && state.mode === 'focus' && settings.vignette;
  if (island.dataset.vignette !== String(vignetteOn)) {
    island.dataset.vignette = String(vignetteOn);
    window.notch.setVignette(vignetteOn);
  }
  publishNow();
  const trayKey = `${state.mode}:${state.running}:${Math.ceil(currentRemaining())}`;
  if (trayKey !== render.lastTrayKey) {
    render.lastTrayKey = trayKey;
    window.notch.setTrayState({ mode: state.mode, remaining: currentRemaining(), running: state.running });
  }
}

// Tell Task OS what is running, only when it changes.
function publishNow() {
  const nowState = state.running ? 'running' : state.sessionId && !state.completion ? 'paused' : 'idle';
  const taskId = nowState === 'idle' ? null : state.sessionTaskId;
  const key = `${nowState}|${taskId}|${state.mode}|${state.deadline}`;
  if (key === publishNow.last) return;
  publishNow.last = key;
  window.notch.taskosState({
    state: nowState,
    task_id: isRemote(taskId) ? taskId.slice(TOS.length) : null,
    mode: state.mode,
    ends_at: state.running ? state.deadline : null,
    remaining: Math.round(exactRemaining()),
    duration: state.sessionDurationMinutes * MINUTE,
  });
}

window.notch.onTaskos((value) => {
  if (value.online && !remote.online) publishNow.last = null;
  const changed = JSON.stringify(value.tasks) !== JSON.stringify(remote.tasks) || value.online !== remote.online;
  remote = value;
  if (changed && !state.creating && !state.editingTaskId) render();
});

window.notch.onTaskosRequest(async (req) => {
  const id = req.task_id ? TOS + req.task_id : null;
  if (req.cmd === 'start' && id) {
    if (state.running && state.sessionTaskId === id) return;
    if (state.running || state.completionBusy || (state.completion && !state.completionSaved)) {
      setScreen('timer');
      showNotice('Finish the current session first', true);
      return;
    }
    if (req.card && !remoteTasks().some((task) => task.id === id)) extraRemote = [...extraRemote, toNotch(req.card)];
    if (await playTask(id)) startTimer();
  } else if (req.cmd === 'pause' && state.running) pauseTimer();
  else if (req.cmd === 'resume' && !state.running && state.sessionId && !state.completion) startTimer();
  else if (req.cmd === 'finish' && state.running) finishTimer(false);
});

function updateMousePassthrough(event) {
  if (Number.isFinite(event?.clientX) && Number.isFinite(event?.clientY)) {
    const bounds = island.getBoundingClientRect();
    const canopy = state.expanded && event.clientY - bounds.top <= 26 && !event.target?.closest?.('button,input,textarea,select,[contenteditable="true"]');
    island.classList.toggle('canopy-grab', canopy);
  }
  if (durationDrag || windowDrag) {
    if (mouseIgnored) { mouseIgnored = false; window.notch.setIgnoreMouse(false); }
    return;
  }
  if (Number.isFinite(event?.clientX) && Number.isFinite(event?.clientY)) lastPointerPosition = { x:event.clientX, y:event.clientY };
  const bounds = island.getBoundingClientRect();
  const x = event?.clientX ?? lastPointerPosition.x;
  const y = event?.clientY ?? lastPointerPosition.y;
  const inside = x >= bounds.left && x <= bounds.right && y >= bounds.top && y <= bounds.bottom;
  const ignore = !inside;
  if (ignore !== mouseIgnored) {
    mouseIgnored = ignore;
    window.notch.setIgnoreMouse(ignore);
  }
}

function beginCreate() {
  if (state.completionBusy || state.running) return;
  state.creating = true;
  state.createDraft = '';
  state.createSize = 'medium';
  state.editingTaskId = null;
  setScreen('tasks');
  requestAnimationFrame(() => {
    const input = $('#task-compose-input');
    if (!input) return;
    input.focus({ preventScroll: true });
  });
}

function cancelCreate() {
  state.creating = false;
  state.createDraft = '';
  state.createSize = 'medium';
  render();
}

async function submitTask() {
  if (taskWriteBusy || state.completionBusy || !state.creating) return;
  const title = state.createDraft.trim();
  if (!title || title.length > 120) {
    showNotice('Name needs 1–120 characters', true);
    $('#task-compose-input')?.focus({ preventScroll: true });
    return;
  }
  const size = normalizeSize(state.createSize, 'medium');
  const task = { id: crypto.randomUUID(), title, estimate: 1, done: 0, archived: false, size };
  taskWriteBusy = true;
  try {
    const shouldArm = !state.running && (!state.completion || state.completionSaved);
    let nextTasks = [...tasks, task];
    let newId = task.id;
    if (remote.online) {
      // Online, a new task is a Task OS card for today; offline it waits in the Inbox.
      try {
        const created = await window.notch.taskosCreate({ tx: title, est: settings.presets.focus[size] });
        remote = created.taskos;
        nextTasks = tasks;
        newId = TOS + created.card.id;
      } catch {}
    }
    const result = await persistTasks(nextTasks, shouldArm ? newId : armedTaskId);
    if (result?.tasks) mergeTasks(result.tasks);
    if (result && 'armedTaskId' in result) armedTaskId = result.armedTaskId;
    state.creating = false;
    state.createDraft = '';
    state.createSize = 'medium';
    if (shouldArm) {
      const patch = applySize(size, 'focus');
      Object.assign(pendingSettings, patch);
      await enqueueSetting(patch, patch);
      cancelFocusInitiation();
      state.mode = 'focus';
      state.completion = null;
      state.completionSaved = true;
      rearmAfterEdit();
    }
    setScreen('tasks');
    showNotice('');
  } catch (error) {
    showNotice(error?.message || 'Could not save task · your draft is still here', true);
  } finally { taskWriteBusy = false; render(); }
}

function captureKey(event) {
  if (!state.shortcutCapture) return;
  if (event.key === 'Escape' && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
    event.preventDefault(); event.stopPropagation(); stopShortcutCapture(true); setScreen('settings'); return;
  }
  if (event.key === 'Enter' && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
    event.preventDefault(); event.stopPropagation(); saveShortcutCandidate(); return;
  }
  if (['Alt', 'Control', 'Meta', 'Shift'].includes(event.key)) return;
  const hasPrimary = event.altKey || event.ctrlKey || event.metaKey;
  if (!hasPrimary) return;
  event.preventDefault(); event.stopPropagation();
  const modifiers = [];
  if (event.altKey) modifiers.push('Alt');
  if (event.ctrlKey) modifiers.push('Ctrl');
  if (event.metaKey) modifiers.push(navigator.platform.includes('Mac') ? 'Command' : 'Ctrl');
  if (event.shiftKey) modifiers.push('Shift');
  const code = event.code || '';
  const specialKeys = {
    Space: 'Space', Escape: 'Esc', Enter: 'Enter', NumpadEnter: 'Enter', Backspace: 'Backspace', Delete: 'Delete',
    Insert: 'Insert', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown',
    ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', Tab: 'Tab',
    Equal: 'Plus', NumpadAdd: 'Plus', Minus: '-', NumpadSubtract: '-', BracketLeft: '[', BracketRight: ']',
    Backslash: '\\', Semicolon: ';', Quote: "'", Backquote: '`', Comma: ',', Period: '.', Slash: '/',
  };
  const key = /^Key[A-Z]$/.test(code) ? code.slice(3)
    : /^Digit\d$/.test(code) ? code.slice(5)
    : /^F([1-9]|1\d|2[0-4])$/.test(code) ? code
    : specialKeys[code];
  if (!key) return;
  state.shortcutCandidate = [...new Set([...modifiers, key])].join('+');
  render();
}

async function startShortcutCapture() {
  const request = ++shortcutCaptureRequest;
  state.shortcutPrevious = settings.shortcut;
  state.shortcutCandidate = '';
  state.shortcutCapture = true;
  try {
    await window.notch.setShortcutCapture(true);
    if (request !== shortcutCaptureRequest || state.screen !== 'shortcut') {
      await window.notch.setShortcutCapture(false);
      return;
    }
    $('#shortcutField').focus({ preventScroll: true });
    render();
  } catch (error) {
    if (request === shortcutCaptureRequest) state.shortcutCapture = false;
    showNotice(error?.message || 'Could not start shortcut capture', true);
    render();
  }
}

async function stopShortcutCapture(cancel) {
  if (!state.shortcutCapture && !cancel) return;
  shortcutCaptureRequest += 1;
  const wasCapturing = state.shortcutCapture;
  state.shortcutCapture = false;
  state.shortcutCandidate = '';
  if (wasCapturing || cancel) {
    try { await window.notch.setShortcutCapture(false); }
    catch (error) { showNotice(error?.message || 'Could not restore shortcut', true); }
  }
  render();
}

async function saveShortcutCandidate() {
  if (!state.shortcutCandidate) { showNotice('Press a shortcut first', true); return; }
  const candidate = state.shortcutCandidate;
  try {
    const result = await window.notch.saveSettings({ shortcut: candidate });
    settings.shortcut = result.shortcut;
    state.shortcutCapture = false;
    state.shortcutCandidate = '';
    await window.notch.setShortcutCapture(false);
    showNotice('');
    setScreen('settings');
  } catch (error) {
    showNotice(error?.message || 'Shortcut is unavailable', true);
    render();
  }
}

function chordForEvent(event) { captureKey(event); }

function beginWindowDrag(event) {
  if (event.button !== 0 || windowDrag || durationDrag) return;
  const inPill = !state.expanded && !!event.target.closest('#pill');
  const bounds = island.getBoundingClientRect();
  const inCanopy = state.expanded && event.clientY - bounds.top <= 26 &&
    !event.target.closest('button,input,textarea,select,[contenteditable="true"]');
  if (!inPill && !inCanopy) return;
  windowDrag = { pointerId:event.pointerId, startX:event.clientX, startY:event.clientY, inPill, activated:false };
  try { island.setPointerCapture(event.pointerId); } catch {}
  window.notch.setIgnoreMouse(false);
  mouseIgnored = false;
}

function finishWindowDrag(commit, event) {
  if (!windowDrag) return;
  const drag = windowDrag;
  windowDrag = null;
  document.documentElement.classList.remove('window-dragging');
  try { if (island.hasPointerCapture(drag.pointerId)) island.releasePointerCapture(drag.pointerId); } catch {}
  if (commit && drag.activated) {
    window.notch.dragEnd();
    suppressWindowClick = true;
    setTimeout(() => { suppressWindowClick = false; }, 500);
  } else if (drag.activated) {
    window.notch.dragEnd();
  }
  updateMousePassthrough(event);
}

let suppressWindowClick = false;
let suppressDurationClick = false;
clockSlot.addEventListener('pointerdown', (event) => {
  if (event.button !== 0 || !event.target.closest('#clockButton') || !durationGestureAllowed()) return;
  const startValue = settings[durationKey()];
  durationDrag = { pointerId:event.pointerId, startX:event.clientX, startValue, preview:startValue, activated:false };
  try { clockSlot.setPointerCapture(event.pointerId); } catch {}
  window.notch.setIgnoreMouse(false);
  mouseIgnored = false;
});
island.addEventListener('pointerdown', beginWindowDrag);
window.addEventListener('pointermove', (event) => {
  if (durationDrag && event.pointerId === durationDrag.pointerId) {
    const drag = durationDrag;
    const dx = event.clientX - drag.startX;
    if (!drag.activated && Math.abs(dx) >= 4) {
      drag.activated = true;
      document.documentElement.classList.add('duration-dragging');
      timerNote.hidden = true;
      timerNote.classList.remove('adjust-hint');
    }
    if (drag.activated) {
      event.preventDefault();
      drag.preview = clamp(drag.startValue + Math.round(dx / 6), 1, 90);
      const button = $('#clockButton');
      if (button) {
        button.textContent = fmt(drag.preview * MINUTE);
        button.setAttribute('aria-label', `${drag.preview} minutes`);
      }
    }
  }
  if (windowDrag && event.pointerId === windowDrag.pointerId) {
    const drag = windowDrag;
    const dx = event.clientX - drag.startX;
    if (!drag.activated && Math.hypot(dx, event.clientY - drag.startY) >= 4) {
      drag.activated = true;
      document.documentElement.classList.add('window-dragging');
      window.notch.dragStart();
    }
    if (drag.activated) {
      event.preventDefault();
      window.notch.dragMove();
    }
  }
  if (!durationDrag && !windowDrag) updateMousePassthrough(event);
});
window.addEventListener('pointerup', (event) => {
  if (durationDrag && event.pointerId === durationDrag.pointerId) finishDurationDrag(true, event);
  if (windowDrag && event.pointerId === windowDrag.pointerId) finishWindowDrag(true, event);
});
window.addEventListener('pointercancel', (event) => {
  if (durationDrag && event.pointerId === durationDrag.pointerId) finishDurationDrag(false, event);
  if (windowDrag && event.pointerId === windowDrag.pointerId) finishWindowDrag(false, event);
});
window.addEventListener('blur', () => {
  if (durationDrag) finishDurationDrag(false);
  if (windowDrag) finishWindowDrag(false);
});
document.addEventListener('click', (event) => {
  if (suppressDurationClick && event.target.closest('#clockSlot')) {
    suppressDurationClick = false; event.preventDefault(); event.stopPropagation();
  } else if (suppressWindowClick) {
    suppressWindowClick = false; event.preventDefault(); event.stopPropagation();
  }
}, true);
clockSlot.addEventListener('click', (event) => { if (event.target === clockSlot && event.detail > 0) enterDurationEdit(); });
pill.addEventListener('click', () => { if (suppressWindowClick) return; setScreen('timer'); });
island.addEventListener('click', (event) => {
  if (suppressWindowClick) { event.preventDefault(); event.stopPropagation(); return; }
  if (!state.expanded && event.target === island) { setScreen('timer'); return; }
  if (state.expanded && (event.target === island || event.target.classList?.contains('view'))) setExpanded(false);
});

$('#openMenu').addEventListener('click', () => setScreen('settings'));
$('#timerList').addEventListener('click', () => {
  if (state.completionBusy || state.running) return;
  setScreen('tasks');
});
timerTask.addEventListener('click', () => {
  if (state.running || state.completionBusy) return;
  setScreen('tasks');
});
document.querySelectorAll('[data-screen]').forEach((button) => button.addEventListener('click', () => setScreen(button.dataset.screen)));
document.querySelectorAll('[data-back]').forEach((button) => button.addEventListener('click', () => { if (button.dataset.back === 'settings' && state.screen === 'shortcut') stopShortcutCapture(true); setScreen(button.dataset.back); }));
document.querySelectorAll('.mode').forEach((button) => button.addEventListener('click', () => setMode(button.dataset.mode)));
document.querySelectorAll('[data-create]').forEach((button) => button.addEventListener('click', () => {
  if (state.completionBusy) return;
  beginCreate();
}));
document.querySelectorAll('[data-preset-step]').forEach((button) => button.addEventListener('click', () => {
  const [mode, size] = String(button.dataset.presetStep || '').split('.');
  if (!['focus', 'break'].includes(mode) || !SIZE_KEYS.includes(size)) return;
  const presets = normalizePresets(pendingSettings.presets || settings.presets);
  const nextValue = clamp(presets[mode][size] + Number(button.dataset.delta), 1, 90);
  if (presets[mode][size] === nextValue) return;
  presets[mode][size] = nextValue;
  const patch = { presets };
  const sizeField = mode === 'focus' ? 'focusSize' : 'breakSize';
  const minField = mode === 'focus' ? 'focusMin' : 'breakMin';
  if ((pendingSettings[sizeField] ?? settings[sizeField]) === size) {
    patch[minField] = nextValue;
    pendingSettings[minField] = nextValue;
  }
  pendingSettings.presets = presets;
  enqueueSetting(patch, patch, () => {
    if (!state.running && !state.completion && state.mode === mode && settings[sizeField] === size) rearmAfterEdit();
  });
}));
document.querySelectorAll('[data-setting-toggle]').forEach((button) => button.addEventListener('click', () => {
  const key = button.dataset.settingToggle;
  const value = !(pendingSettings[key] ?? settings[key]);
  pendingSettings[key] = value;
  enqueueSetting({ [key]: value }, { [key]: value });
}));
$('#shortcutField').addEventListener('keydown', chordForEvent);
$('#clockSlot').addEventListener('wheel', (event) => {
  event.preventDefault();
  cyclePreset(event.deltaY < 0 ? 1 : -1);
}, { passive:false });
clockSlot.addEventListener('keydown', (event) => {
  if (event.target.id !== 'clockButton' || !['ArrowLeft', 'ArrowRight'].includes(event.key) || !durationGestureAllowed()) return;
  event.preventDefault();
  cyclePreset(event.key === 'ArrowRight' ? 1 : -1);
});
document.addEventListener('keydown', (event) => {
  island.classList.add('instant-ui');
  if (state.shortcutCapture) { captureKey(event); return; }
  if (state.durationEditing && event.target.id === 'durationInput') {
    if (event.key === 'Enter') { event.preventDefault(); commitDuration(); }
    else if (event.key === 'Escape') { event.preventDefault(); cancelDuration(); }
    return;
  }
  if (event.key === 'Escape') {
    if (durationDrag) { event.preventDefault(); finishDurationDrag(false, event); return; }
    if (windowDrag) { event.preventDefault(); finishWindowDrag(false, event); return; }
    if (state.editingTaskId) { event.preventDefault(); cancelEditTask(); return; }
    if (state.creating) { event.preventDefault(); cancelCreate(); return; }
    if (state.screen === 'shortcut') { event.preventDefault(); stopShortcutCapture(true); setScreen('settings'); return; }
    if (state.screen !== 'timer') { event.preventDefault(); setScreen('timer'); return; }
    if (state.expanded) { event.preventDefault(); setExpanded(false); }
    return;
  }
  if (event.code === 'Space' && state.screen === 'timer' && !activeControlEditable() && !event.target.closest('button,input,textarea,select,[contenteditable="true"]')) {
    event.preventDefault(); toggleTimer();
  }
  if ((event.key === 'Enter' || event.key === 'f') && state.running && state.screen === 'timer' && !activeControlEditable() && !event.metaKey && !event.ctrlKey && !event.altKey) {
    event.preventDefault();
    finishTimer(false);
  }
});
window.addEventListener('mousemove', updateMousePassthrough);
document.addEventListener('pointerdown', () => { island.classList.remove('instant-ui'); suppressDurationClick = false; suppressWindowClick = false; }, true);
document.addEventListener('click', (event) => { if (event.detail === 0) island.classList.add('instant-ui'); }, true);
document.querySelector('.stage').addEventListener('click', (event) => {
  if (state.expanded && event.target === event.currentTarget) setExpanded(false);
});

window.notch.onCmd((cmd) => {
  island.classList.add('instant-ui');
  if (state.shortcutCapture || activeControlEditable()) return;
  if (cmd === 'toggle' || cmd === 'pause') { if (cmd === 'pause' && !state.running) return; toggleTimer(); }
  else if (cmd === 'reset') resetTimer();
  else if (cmd === 'finish') { if (state.running) finishTimer(false); }
  else if (cmd === 'start-focus') { if (!state.running) { if (state.mode !== 'focus') setMode('focus'); startTimer(); } }
  else if (cmd === 'start-break') { if (!state.running) { if (state.mode !== 'break') setMode('break'); startTimer(); } }
});
window.notch.onExpand((expanded) => { island.classList.add('instant-ui'); setExpanded(expanded); });
window.notch.onNavigate((screen) => { island.classList.add('instant-ui'); if (views[screen]) setScreen(screen); });
window.notch.onSettings((value) => {
  const changedFocus = Number.isInteger(value.focusMin) && value.focusMin !== settings.focusMin;
  const changedBreak = Number.isInteger(value.breakMin) && value.breakMin !== settings.breakMin;
  if (Number.isInteger(value.focusMin)) settings.focusMin = value.focusMin;
  if (Number.isInteger(value.breakMin)) settings.breakMin = value.breakMin;
  if (value.focusSize) settings.focusSize = normalizeSize(value.focusSize, settings.focusSize);
  if (value.breakSize) settings.breakSize = normalizeSize(value.breakSize, settings.breakSize);
  if (value.presets) settings.presets = normalizePresets(value.presets);
  if (!state.running && !state.completion && ((state.mode === 'focus' && changedFocus) || (state.mode === 'break' && changedBreak))) rearmAfterEdit();
  render();
});
window.notch.onCaptureRestored(() => { state.shortcutCapture = false; state.shortcutCandidate = ''; if (state.screen === 'shortcut') setScreen('settings'); else render(); });

setInterval(() => {
  if (!state.running) return;
  const remaining = currentRemaining();
  if (remaining <= 0) finishTimer(true);
  else { state.remaining = remaining; render(); }
}, 200);

(async function boot() {
  try {
    const saved = await window.notch.loadSettings();
    const presets = normalizePresets(saved.presets);
    const focusSize = normalizeSize(saved.focusSize, 'medium');
    const breakSize = normalizeSize(saved.breakSize, 'short');
    settings = {
      ...settings,
      presets,
      focusSize,
      breakSize,
      focusMin: Number.isInteger(saved.focusMin) ? saved.focusMin : presets.focus[focusSize],
      breakMin: Number.isInteger(saved.breakMin) ? saved.breakMin : presets.break[breakSize],
      launchAtLogin: !!saved.launchAtLogin,
      trayIcon: saved.trayIcon !== false,
      sound: saved.sound !== false,
      vignette: saved.vignette !== false,
      shortcut: saved.shortcut || 'Alt+Space',
    };
    tasks = Array.isArray(saved.tasks)
      ? saved.tasks.map((task) => ({ ...task, size: normalizeSize(task.size, 'medium') }))
      : [];
    armedTaskId = saved.armedTaskId || null;
    stats = { ...stats, ...(saved.stats || {}) };
    remote = await window.notch.taskosGet();
  } catch (error) { showNotice(error?.message || 'Could not load settings', true); }
  state.remaining = durationSeconds();
  render();
})();
