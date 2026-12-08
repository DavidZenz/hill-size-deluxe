import { attachBrowserMouse, tickHz } from '../analysis/fixed-tick-input.mjs';
import { hills, defaultHill } from './hills.mjs';
import { createLiveJumpInput } from './live-jump-input.mjs';
import {
  createCupRun, createPracticeRun, createRun, demoInput, gateSignal, gateTick, readReplay, replayInput, resultPresentation, timingCue,
} from './simulation.mjs';
import { createSlopeView } from './slope-view.mjs';
import { createCupView } from './cup-view.mjs';

const byId = id => document.getElementById(id);
const elements = Object.fromEntries([
  'hill-title', 'hill-k', 'hill-class', 'wind-value', 'best-value', 'stage', 'scene', 'camera-select', 'fullscreen', 'skier-side-view',
  'phase-label', 'gate-light', 'gate-seconds', 'speed-value', 'cue', 'live-distance', 'distance-label', 'gl-error', 'profile', 'profile-status',
  'hill-select', 'hill-count', 'setup-class', 'pause-jump', 'pause-dialog', 'resume-jump', 'end-jump', 'cup-target',
  'setup-k', 'guide-toggle', 'start-jump', 'watch-demo', 'result-label', 'result-distance', 'result-points', 'result-points-label', 'judges',
  'result-note', 'play-last', 'lock-pointer', 'notice', 'open-controls', 'open-replays', 'controls-dialog', 'replays-dialog',
  'replay-description', 'replay-watch', 'replay-save', 'replay-file', 'replay-notice', 'open-cup', 'open-team-cup', 'cup-dialog',
].map(id => [id, byId(id)]));

const tickMs = 1000 / tickHz;
const storageKey = 'northline.practice.v1';
const defaultSeed = 502;
const meters = value => `${value.toFixed(2)} m`;
const profileCanvas = elements.profile;
const profileContext = profileCanvas.getContext('2d');
const cueTitle = elements.cue.querySelector('strong');
const cueHelp = elements.cue.querySelector('span');
const controlDialog = elements['controls-dialog'];
const replayDialog = elements['replays-dialog'];
const cupDialog = elements['cup-dialog'];
const pauseDialog = elements['pause-dialog'];
const inputs = { keyboard: 0, mouse: 0, touch: 0 };
const pitchInputs = { keyboard: 0, touch: 0 };
const touchPointers = new Map();
const inputButtons = new Map([['KeyZ', 1], ['KeyX', 2]]);
const pitchButtons = new Map([['ArrowUp', 1], ['ArrowDown', 2]]);
const number = new Intl.NumberFormat('en', { maximumFractionDigits: 1 });
const coarsePointer = window.matchMedia('(pointer: coarse)');
const judgeCells = Array.from({ length: 5 }, () => document.createElement('span'));
elements.judges.append(...judgeCells);

let preferences = {};
try { preferences = JSON.parse(localStorage.getItem(storageKey) ?? '{}') ?? {}; } catch { /* Private storage is optional. */ }
const best = new Map(Object.entries(preferences.best ?? {}).filter(([, value]) => Number.isFinite(value)));
const cupRecords = new Map(Object.entries(preferences.cupRecords ?? {}).filter(([, value]) => Number.isFinite(value) && value > 0));
let hill = hills.find(candidate => candidate.id === preferences.hill) ?? defaultHill;
let run = createRun(hill, defaultSeed);
let sessionWobble;
let heldKeyboard = 0;
let heldMouse = 0;
let session = null;
let lastReplay;
let resultShown = null;
let cupResultShown = null;
let lastFrame = performance.now();
let view;
const guide = elements['guide-toggle'];
guide.checked = preferences.guide !== false;
const cameraSelect = elements['camera-select'];
const cameraModes = Array.from(cameraSelect.options, option => option.value);
cameraSelect.value = cameraModes.includes(preferences.camera) ? preferences.camera : 'follow';

function savePreferences() {
  try {
    localStorage.setItem(storageKey, JSON.stringify({
      hill: hill.id, guide: guide.checked, camera: cameraSelect.value,
      best: Object.fromEntries(best), cupRecords: Object.fromEntries(cupRecords),
    }));
  }
  catch { /* The app remains playable when storage is unavailable. */ }
}

function write(node, value) {
  if (node.textContent !== value) node.textContent = value;
}

function notify(message, node = elements.notice) {
  write(node, message);
  node.hidden = !message;
}

for (const candidate of hills) {
  elements['hill-select'].add(new Option(`${candidate.name} · K${candidate.kPoint}`, candidate.id));
}
write(elements['hill-count'], `${hills.length} hills`);

function updateHill(hillToShow) {
  hill = hillToShow;
  write(elements['hill-title'], hill.name);
  write(elements['hill-k'], `K${hill.kPoint}`);
  write(elements['setup-k'], `K${hill.kPoint}`);
  write(elements['hill-class'], hill.className);
  write(elements['setup-class'], hill.className);
  elements['hill-select'].value = hill.id;
  write(elements['best-value'], best.has(hill.id) ? meters(best.get(hill.id)) : '—');
  view?.setHill(hill);
  savePreferences();
}

function timeline(timestamp, onSession = session) {
  return (onSession.pausedAt ?? timestamp) - onSession.startedAt - onSession.pauseTime;
}

function setButton(source, mask, active, timestamp) {
  if (session?.pausedAt != null) return;
  const previous = inputs.keyboard | inputs.mouse | inputs.touch;
  inputs[source] = active ? inputs[source] | mask : inputs[source] & ~mask;
  if (!session?.input || session.ended) return;
  const next = inputs.keyboard | inputs.mouse | inputs.touch;
  for (const button of [1, 2]) {
    if ((previous ^ next) & button) session.input.recordButton(timeline(timestamp), button, Boolean(next & button));
  }
}

function setPitch(source, mask, active, timestamp) {
  if (!session?.input || session.ended || session.pausedAt !== null) return;
  const previous = pitchInputs.keyboard | pitchInputs.touch;
  pitchInputs[source] = active ? pitchInputs[source] | mask : pitchInputs[source] & ~mask;
  const next = pitchInputs.keyboard | pitchInputs.touch;
  if ((previous ^ next) & mask) {
    session.input.recordPitch(timeline(timestamp), mask, Boolean(next & mask));
  }
}

function resetControls(timestamp) {
  for (const source of Object.keys(inputs)) {
    for (const mask of [1, 2]) setButton(source, mask, false, timestamp);
  }
  session?.input?.releasePitch(timeline(timestamp));
  pitchInputs.keyboard = 0;
  pitchInputs.touch = 0;
  touchPointers.clear();
}

function trackMouseButtons(event) {
  heldMouse = event.buttons & 3;
  if (!session?.mouseHeldOnEntry) return;
  for (const mask of [1, 2]) setButton('mouse', mask, Boolean(heldMouse & mask), event.timeStamp);
  session.mouseHeldOnEntry = heldMouse !== 0;
}

window.addEventListener('mousedown', trackMouseButtons, true);
window.addEventListener('mouseup', trackMouseButtons, true);

attachBrowserMouse(elements.scene, {
  recordMove(time, dx, dy) {
    if (session?.input && !session.ended && session.pausedAt === null) {
      session.input.recordMove(timeline(time), Math.round(dx), Math.round(dy));
    }
  },
  recordButton(time, mask, down) { setButton('mouse', mask, down, time); },
  releaseButtons(time) { for (const mask of [1, 2]) setButton('mouse', mask, false, time); },
}, { pointerLockOnly: true });

elements.scene.addEventListener('contextmenu', event => {
  if (document.pointerLockElement === elements.scene) event.preventDefault();
});
async function lockMouse() {
  try {
    try { await elements.scene.requestPointerLock({ unadjustedMovement: true }); }
    catch (error) {
      if (error.name !== 'NotSupportedError') throw error;
      await elements.scene.requestPointerLock();
    }
  } catch {
    notify('Mouse lock is unavailable. Use the keyboard controls.');
  }
}
elements['lock-pointer'].addEventListener('click', () => {
  if (document.pointerLockElement) document.exitPointerLock();
  else lockMouse();
});
document.addEventListener('pointerlockchange', () => {
  write(elements['lock-pointer'], document.pointerLockElement === elements.scene ? 'Release mouse' : 'Use mouse');
});

function keyboard(event, pressed) {
  const action = inputButtons.get(event.code);
  if (action) heldKeyboard = pressed ? heldKeyboard | action : heldKeyboard & ~action;
  const direction = pitchButtons.get(event.key);
  const editing = controlDialog.open || replayDialog.open || cupDialog.open || event.target.closest?.('input, select, textarea');
  if (pressed && !event.repeat && !event.metaKey && !event.ctrlKey && !event.altKey && !editing
      && (event.code === 'KeyP' || (event.key === 'Escape' && !document.pointerLockElement && !pauseDialog.open))
      && session && !session.ended) {
    event.preventDefault();
    if (pauseDialog.open) resumeJump(event.timeStamp);
    else if (event.key === 'Escape' && session.mode === 'replay') endJump(event.timeStamp);
    else pauseJump(event.timeStamp);
    return;
  }
  if (pauseDialog.open) return;
  if (pressed && editing) return;
  const activatesControl = (event.key === 'Enter' || event.code === 'Space') && event.target.closest?.('button, a');
  if (pressed && !event.repeat && !event.metaKey && !event.ctrlKey && !event.altKey
      && session?.input && !session.ended && run.result && !action && event.code !== 'KeyC'
      && (event.key.length === 1 || event.key === 'Enter') && !activatesControl) {
    event.preventDefault();
    session.input.confirm(timeline(event.timeStamp));
    return;
  }
  if (pressed && event.code === 'KeyC' && !event.repeat && !event.metaKey && !event.ctrlKey && !event.altKey && view) {
    cameraSelect.value = cameraModes[(cameraSelect.selectedIndex + 1) % cameraModes.length];
    savePreferences();
  }
  if ((action || direction) && session?.input && !session.ended) {
    event.preventDefault();
    if (event.repeat) return;
    if (action) setButton('keyboard', action, pressed, event.timeStamp);
    if (direction) setPitch('keyboard', direction, pressed, event.timeStamp);
  }
  if (pressed && event.code === 'Space' && !event.repeat && !event.target.closest?.('button, a')) {
    event.preventDefault();
    if (!session || session.ended) start('live');
  }
}

for (const control of document.querySelectorAll('.touch-controls button')) {
  const update = control.dataset.action ? setButton : setPitch;
  const mask = Number(control.dataset.action ?? control.dataset.pitch);
  control.addEventListener('pointerdown', event => {
    if (event.button !== 0 || [...touchPointers.values()].includes(control)) return;
    control.setPointerCapture(event.pointerId);
    touchPointers.set(event.pointerId, control);
    update('touch', mask, true, event.timeStamp);
  });
  for (const releaseEvent of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    control.addEventListener(releaseEvent, event => {
      if (touchPointers.get(event.pointerId) !== control) return;
      touchPointers.delete(event.pointerId);
      update('touch', mask, false, event.timeStamp);
    });
  }
}

window.addEventListener('keydown', event => keyboard(event, true));
window.addEventListener('keyup', event => keyboard(event, false));
function clearHeldControls(timestamp) {
  heldKeyboard = 0;
  heldMouse = 0;
  if (session) session.mouseHeldOnEntry = false;
  resetControls(timestamp);
}
window.addEventListener('blur', event => clearHeldControls(event.timeStamp));
function updatePauseClock(now) {
  if (!session || session.ended) return;
  if (document.hidden || pauseDialog.open) session.pausedAt ??= now;
  else if (session.pausedAt !== null) {
    session.pauseTime += now - session.pausedAt;
    session.pausedAt = null;
  }
}
document.addEventListener('visibilitychange', () => {
  const now = performance.now();
  if (document.hidden) clearHeldControls(now);
  updatePauseClock(now);
});

function pauseJump(now) {
  if (!session || session.ended || pauseDialog.open) return;
  advance(now);
  if (session.ended) return;
  const { mode, cupTurn } = session;
  session.lockBeforePause = document.pointerLockElement === elements.scene;
  write(elements['end-jump'], cupTurn ? (cupTurn.teamName ? 'End Team Cup' : 'End World Cup')
    : mode === 'live' ? 'End practice' : mode === 'replay' ? 'Stop replay' : 'Stop demo');
  pauseDialog.showModal();
  updatePauseClock(now);
  if (session.lockBeforePause) document.exitPointerLock();
}

function resumeJump(now) {
  pauseDialog.close();
  updatePauseClock(now);
  if (!session || session.ended) return;
  if (session.input) {
    let heldTouch = 0;
    for (const control of touchPointers.values()) heldTouch |= Number(control.dataset.action ?? 0);
    for (const [source, held] of [['keyboard', heldKeyboard], ['mouse', heldMouse], ['touch', heldTouch]]) {
      for (const mask of [1, 2]) setButton(source, mask, Boolean(held & mask), now);
    }
    session.mouseHeldOnEntry = heldMouse !== 0;
    session.input.releasePitch(timeline(now));
    pitchInputs.keyboard = 0;
    pitchInputs.touch = 0;
    session.input.resume();
  }
  if (session.lockBeforePause) lockMouse();
}

function endJump(now) {
  if (!session || session.ended) return;
  if (session.pausedAt === null) advance(now);
  if (session.ended) return;
  const { cupTurn } = session;
  pauseDialog.close();
  session = null;
  resetControls(now);
  run = createRun(hill, defaultSeed);
  showResult(null);
  setCupControls(false);
  write(elements['start-jump'].firstChild, 'Start jump ');
  if (cupTurn) {
    cupView.abortJump();
    notify(cupTurn.teamName ? 'Team Cup ended.' : 'World Cup ended.');
  }
}

elements['pause-jump'].addEventListener('click', event => pauseJump(event.timeStamp));
elements['resume-jump'].addEventListener('click', event => resumeJump(event.timeStamp));
elements['end-jump'].addEventListener('click', event => endJump(event.timeStamp));
pauseDialog.addEventListener('cancel', event => {
  event.preventDefault();
  resumeJump(event.timeStamp);
});

function showResult(result, finalSummary = false) {
  if (result !== resultShown) {
    resultShown = result;
    cupResultShown = result && session?.cupTurn ? cupView.previewJump(result) : null;
    if (result && run.recordSeed !== undefined) {
      cupRecords.set(hill.id, result.distance);
      savePreferences();
    }
    write(elements['result-label'], result ? result.disqualified ? 'No score' : result.fell ? 'Fall' : 'Clean landing' : '—');
    elements['result-label'].classList.toggle('result-fall', Boolean(result?.fell));
    write(elements['result-distance'], result && !result.disqualified ? result.distance.toFixed(2) : '—');
    write(elements['result-points'], '—');
    elements.judges.hidden = !result?.marks?.length || result.disqualified;
    write(elements['result-note'], result
      ? run.phase === 'gate-timeout' ? 'The gate closed before the jumper started.'
        : result.disqualified ? 'Return to the gate and try the takeoff again.' : 'Rollout in progress.'
      : 'Your results appear after the first landing.');
  }
  const pointsLabel = elements['result-points-label'];
  const caption = session?.cupTurn ? 'Hill total' : 'Points';
  if (!result) {
    write(pointsLabel, caption);
    return;
  }
  const { marks, showPoints } = resultPresentation(result, run.lastJudgeTick, finalSummary ? Infinity : run.lastMotionTick);
  if (showPoints) write(elements['result-points'], number.format(cupResultShown?.score ?? result.total));
  write(pointsLabel, cupResultShown && showPoints ? `${caption} · Place ${cupResultShown.place}` : caption);
  for (const [index, mark] of marks.entries()) {
    const cell = judgeCells[index];
    write(cell, mark === 'pending' ? '—' : result.marks[index].toFixed(1));
    if (cell.dataset.mark === mark) continue;
    cell.dataset.mark = mark;
    cell.title = `Judge ${index + 1}${mark === 'pending' ? ' · waiting for mark' : mark === 'discarded' ? ' · discarded' : ''}`;
  }
}

function syncReplayButtons() {
  for (const id of ['play-last', 'replay-watch', 'replay-save']) elements[id].disabled = !lastReplay;
  write(elements['replay-description'], lastReplay ? `${lastReplay.hill.name} · ${meters(lastReplay.distance)} · 70 Hz recording`
    : 'Complete a jump to save and play its replay.');
}

function setCupControls(jumping) {
  for (const id of ['open-cup', 'open-team-cup', 'open-replays', 'hill-select', 'start-jump', 'watch-demo', 'play-last']) {
    elements[id].disabled = jumping;
  }
  if (!jumping) syncReplayButtons();
}

function start(mode, recorded, cupTurn) {
  const hasLiveInput = mode === 'live' || Boolean(cupTurn && (!cupTurn.cpu || cupTurn.watchOpponent));
  inputs.keyboard = heldKeyboard;
  inputs.mouse = heldMouse;
  pitchInputs.keyboard = 0;
  pitchInputs.touch = 0;
  const entryButtons = hasLiveInput ? inputs.keyboard | inputs.mouse | inputs.touch : 0;
  const skiWobble = sessionWobble?.slice(2);
  if (recorded) updateHill(recorded.hill);
  if (cupTurn) updateHill(hills.find(candidate => candidate.id === cupTurn.hillId));
  if (cupTurn) run = createCupRun(hill, { ...cupTurn, entryButtons, hillRecord: cupRecords.get(hill.id), skiWobble });
  else if (mode === 'live') run = createPracticeRun(hill, { entryButtons, skiWobble });
  else run = createRun(hill, recorded?.seed ?? defaultSeed, { automaticGate: !recorded, wind: recorded?.wind,
    entryButtons: recorded?.entryButtons, dismissResults: Boolean(recorded?.timeout), skiWobble: recorded?.skiWobble });
  if (recorded) sessionWobble = run.state.wobble;
  session = {
    mode, startedAt: performance.now(), pausedAt: null, pauseTime: 0, ended: false,
    input: hasLiveInput ? createLiveJumpInput(entryButtons) : null,
    mouseHeldOnEntry: hasLiveInput && heldMouse !== 0,
    recorded, demoHeld: 0, cupTurn,
  };
  setCupControls(Boolean(cupTurn));
  if (coarsePointer.matches) elements.stage.scrollIntoView({ block: 'start' });
  notify('');
  write(elements['start-jump'].firstChild, cupTurn ? 'Cup jump ' : 'Restart jump ');
  showResult(null);
  if (cupTurn?.cpu && !cupTurn.watchOpponent) {
    while (run.phase !== 'finished') run.step();
    sessionWobble = run.state.wobble;
    finish();
  }
}

function finish() {
  session.ended = true;
  showResult(run.result, true);
  elements['start-jump'].disabled = false;
  write(elements['start-jump'].firstChild, 'Start jump ');
  if (run.result) write(elements['result-note'], run.result.disqualified && !session.cupTurn
    ? 'Return to the gate and try the takeoff again.' : 'Run complete.');
  if (session.cupTurn) setCupControls(false);
  if (session.mode === 'replay' || !run.result) return;
  lastReplay = { hill, distance: run.result.distance, json: run.exportReplay() };
  syncReplayButtons();
  if (session.cupTurn) cupView.finishJump(run.result, run.state.wind, !controlDialog.open && !replayDialog.open);
  if (session.mode === 'live' && !run.result.fell && !run.result.disqualified
    && run.result.distance > (best.get(hill.id) ?? 0)) {
    best.set(hill.id, run.result.distance);
    write(elements['best-value'], meters(run.result.distance));
    savePreferences();
  }
}

function advance(timestamp) {
  if (!session || session.ended) return 1;
  const elapsed = Math.max(0, timeline(timestamp));
  if (session.input) {
    session.input.advanceTo(elapsed, run.step);
  } else {
    const through = Math.floor(elapsed / tickMs);
    while (run.ticks < through && run.phase !== 'finished') {
      if (session.cupTurn?.cpu) {
        run.step();
        continue;
      }
      const frame = session.mode === 'demo' ? demoInput(run, hill, session.demoHeld)
        : replayInput(session.recorded, run.ticks + 1, session.demoHeld);
      if (!frame) {
        finish();
        notify('Replay finished.');
        break;
      }
      session.demoHeld = frame.buttons;
      run.step(frame, 0, frame.confirm);
    }
  }
  if (session.mode !== 'demo') sessionWobble = run.state.wobble;
  showResult(run.result);
  if (session.input && run.result && run.phase !== 'finished') {
    elements['start-jump'].disabled = !run.canDismissResult;
    write(elements['start-jump'].firstChild, 'Continue ');
    if (run.phase === 'result') write(elements['result-note'], 'The jumper has stopped.');
  }
  if (run.phase === 'finished' && !session.ended) finish();
  return session.ended ? 1 : Math.min(1, Math.max(0, (elapsed - run.ticks * tickMs) / tickMs));
}

function drawProfile() {
  if (!profileContext) return;
  const ctx = profileContext;
  const rect = profileCanvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio, 2);
  const width = rect.width;
  const height = rect.height;
  if (width < 8 || height < 8) return;
  if (profileCanvas.width !== Math.round(width * dpr) || profileCanvas.height !== Math.round(height * dpr)) {
    profileCanvas.width = Math.round(width * dpr);
    profileCanvas.height = Math.round(height * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  const { geometry, finishX, kPointX } = hill;
  const altitudeTop = geometry.inrunHeight(0) + 3;
  const altitudeBottom = Math.min(geometry.landingHeight(finishX), geometry.landingHeight(finishX - 48)) - 6;
  const xAt = x => 8 + (width - 16) * x / finishX;
  const yAt = y => 5 + (height - 12) * (altitudeTop - y) / (altitudeTop - altitudeBottom);
  ctx.beginPath();
  for (let index = 0; index <= 120; index++) {
    const x = finishX * index / 120;
    ctx[index ? 'lineTo' : 'moveTo'](xAt(x), yAt(geometry.surfaceHeight(x)));
  }
  ctx.strokeStyle = '#6d8995';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.lineTo(width - 8, height - 3);
  ctx.lineTo(8, height - 3);
  ctx.closePath();
  ctx.fillStyle = 'rgba(97,181,195,.10)';
  ctx.fill();
  for (const [x, color] of [[geometry.takeoffX, '#d1a65b'], [kPointX, '#e5a967']]) {
    ctx.beginPath();
    ctx.moveTo(xAt(x), 0);
    ctx.lineTo(xAt(x), height - 3);
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.62;
    ctx.setLineDash([2, 3]);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.setLineDash([]);
  const x = Math.min(finishX, Math.max(0, run.state.motion.x));
  const y = Math.max(5, Math.min(height - 5, yAt(run.state.motion.height)));
  ctx.beginPath();
  ctx.arc(xAt(x), y, 4, 0, 2 * Math.PI);
  ctx.fillStyle = '#57e2d1';
  ctx.fill();
}

function frame(timestamp) {
  const delta = Math.min(0.1, Math.max(0, (timestamp - lastFrame) / 1000));
  lastFrame = timestamp;
  const alpha = advance(timestamp);
  const skiClearance = view?.render(run, alpha, cameraSelect.value, delta);
  drawProfile();
  const leftKey = coarsePointer.matches ? 'Z' : 'Z/Y';
  const cue = timingCue(run, hill, leftKey);
  const mode = session?.mode;
  const watchingOpponent = Boolean(session?.cupTurn?.cpu);
  const awaitingGateStart = session?.input && !watchingOpponent && run.phase === 'ready';
  const gateOpening = awaitingGateStart && run.state.tick < gateTick - 1;
  const phaseLabel = gateOpening ? 'Gate opening' : cue.label;
  elements['pause-jump'].hidden = !session || session.ended;
  write(elements['phase-label'], session?.pausedAt != null ? 'Paused' : mode === 'demo' && !session.ended
    ? 'Demo' : mode === 'replay' && !session.ended ? 'Replay' : session?.cupTurn && !session.ended
      ? session.cupTurn.name : phaseLabel);
  const light = session && !session.ended ? gateSignal(run.state) : '';
  if (elements['gate-light'].dataset.signal !== light) elements['gate-light'].dataset.signal = light;
  const seconds = run.state.gateSeconds;
  const showCountdown = Boolean(light) && seconds > 0 && seconds < 16;
  elements['gate-seconds'].hidden = !showCountdown;
  if (showCountdown) write(elements['gate-seconds'], `${seconds} s`);
  write(elements['profile-status'], phaseLabel);
  write(cueTitle, phaseLabel);
  const target = run.phase === 'ready' && run.state.tick > 1 ? session?.cupTurn?.target : null;
  write(elements['cup-target'], target ? `To tie the lead · ${target.points.toFixed(1)} pts (≈${target.meters} m)` : '');
  let action = !watchingOpponent && guide.checked && !(mode === 'replay' && run.phase === 'gate-timeout') ? cue.action : '';
  if (session?.input && run.canDismissResult) action = 'Press either jump control or choose Continue';
  if (awaitingGateStart) {
    if (gateOpening) action = '';
    else if (coarsePointer.matches) action = 'Tap Z to leave the gate';
    else if (document.pointerLockElement === elements.scene) action = 'Left-click to leave the gate';
    else action = `Press ${leftKey} or choose Use mouse`;
  }
  write(cueHelp, action);
  elements.cue.classList.toggle('cue-active', guide.checked && Boolean(cue.highlight));
  write(elements['speed-value'], Math.round(run.state.motion.speed * 3.6).toString());
  if (skiClearance !== undefined) {
    write(elements['live-distance'], skiClearance < 0.1 ? '<0.1' : skiClearance.toFixed(1));
    write(elements['distance-label'], 'M TO SNOW');
  } else {
    write(elements['live-distance'], run.result && !run.result.disqualified ? run.result.distance.toFixed(2) : '—');
    write(elements['distance-label'], 'METERS');
  }
  const wind = run.state.wind.x;
  const direction = Math.abs(wind) < 0.1 ? 'Calm' : wind < 0 ? 'headwind' : 'tailwind';
  write(elements['wind-value'], direction === 'Calm' ? direction : `${Math.abs(wind).toFixed(1)} m/s ${direction}`);
}

elements['start-jump'].addEventListener('click', event => {
  if (session?.input && !session.ended && run.result) session.input.confirm(timeline(event.timeStamp));
  else if (!session?.cupTurn || session.ended) start('live');
});
elements['watch-demo'].addEventListener('click', () => start('demo'));
guide.addEventListener('change', savePreferences);
elements['hill-select'].addEventListener('change', () => {
  resetControls(performance.now());
  session = null;
  updateHill(hills.find(candidate => candidate.id === elements['hill-select'].value));
  run = createRun(hill, defaultSeed);
  showResult(null);
  elements['start-jump'].disabled = false;
  write(elements['start-jump'].firstChild, 'Start jump ');
});
cameraSelect.addEventListener('change', () => {
  savePreferences();
  if (session?.input && !session.ended) cameraSelect.blur();
});
elements.fullscreen.addEventListener('click', async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await elements.stage.requestFullscreen();
  } catch { notify('Fullscreen is unavailable in this browser.'); }
});

function showDialog(dialog) {
  if (document.pointerLockElement) document.exitPointerLock();
  resetControls(performance.now());
  dialog.showModal();
}
const cupView = createCupView(hill.id, { showDialog, startJump: turn => start('cup', undefined, turn) });
elements['open-controls'].addEventListener('click', () => showDialog(controlDialog));
elements['open-replays'].addEventListener('click', () => { syncReplayButtons(); showDialog(replayDialog); });
function playLast() {
  if (!lastReplay) return;
  if (replayDialog.open) replayDialog.close();
  start('replay', readReplay(lastReplay.json));
}
elements['play-last'].addEventListener('click', playLast);
elements['replay-watch'].addEventListener('click', playLast);
elements['replay-save'].addEventListener('click', () => {
  if (!lastReplay) return;
  const file = new Blob([lastReplay.json], { type: 'application/json' });
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${lastReplay.hill.id}-hill-size-deluxe.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
elements['replay-file'].addEventListener('change', async event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  try {
    if (file.size > 1_500_000) throw new Error('This replay file is too large.');
    const replay = readReplay(await file.text());
    notify('', elements['replay-notice']);
    replayDialog.close();
    start('replay', replay);
  } catch (error) {
    notify(error instanceof SyntaxError ? 'This file is not a valid replay.' : error.message, elements['replay-notice']);
  }
});

try { view = createSlopeView(elements.scene, elements['skier-side-view']); }
catch {
  elements['gl-error'].hidden = false;
  write(elements['gl-error'], 'The 3D view needs WebGL 2. The hill profile and controls are still available.');
  cameraSelect.disabled = true;
}
updateHill(hill);
syncReplayButtons();
frame(performance.now());
if (view) view.setLoop(frame);
else requestAnimationFrame(function renderFallback(time) { frame(time); requestAnimationFrame(renderFallback); });
