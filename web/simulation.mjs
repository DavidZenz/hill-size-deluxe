import { decodeFixedTickReplay, tickHz } from '../analysis/fixed-tick-input.mjs';
import { createSkiJump, stepSkiJump } from '../analysis/ski-jump.mjs';
import { advanceFlightStyle, evaluateJumpJudging } from '../analysis/jump-judging.mjs';
import { startSkiRollout, stepSkiRollout } from '../analysis/ski-rollout.mjs';
import { initializeCpuControls, sampleCpuControls } from '../analysis/cpu-controls.mjs';
import { decodeWind, dosTimeSeed, encodeWind, initializeWind } from '../analysis/wind.mjs';
import { hills } from './hills.mjs';

export const gateTick = 65;
const maxTicks = 4_200;
const replayFormat = 'hill-size-deluxe';
const replayVersion = 1;
const practicePose = -0.28;
const single = Math.fround;
const idleInput = { buttons: 0, dx: 0, dy: 0, buttonChanges: [] };

export function practiceWind(seed) {
  const x = single(-1.7 + (seed % 19) * 0.08);
  const y = single(0.04);
  return { x, y, variation: single(0.13), speed: single(Math.hypot(x, y)),
    angle: single(Math.atan2(y, x)), seed };
}

export function createRun(hill, seed, {
  automaticGate = true, sampleInput, wind, dismissResults = false, finishAtContact = false,
  entryButtons = 0, hillRecord, recordTime = () => new Date(), skiWobble,
} = {}) {
  const initialWind = wind ? { ...wind, seed } : practiceWind(seed);
  const stoppedPhase = dismissResults ? 'result' : 'finished';
  let state = createSkiJump(initialWind, hill.geometry, skiWobble);
  const initialSkiWobble = state.wobble.slice(2);
  let flight = { cost: 0, airSeconds: 0, prepSeconds: 0 };
  let previous = state;
  let result = null;
  let phase = 'ready';
  let held = 0;
  let awaitingRelease = Boolean(entryButtons);
  let lastJudgeTick = 0;
  let dismissed = false;
  let recordSeed;
  const frames = [];
  const waitingFrames = [];

  function step(frame = idleInput, steering = 0, confirm = false) {
    if (phase === 'finished') return false;
    let { buttons, dx, dy } = frame;
    const cpuInControl = sampleInput && !result;
    if (automaticGate && state.tick === gateTick - 1) buttons |= 1;
    // DOS ignores both jump buttons until it polls a neutral sample.
    awaitingRelease = (awaitingRelease || frame.rearm === true) && buttons !== 0;
    const sampledButtons = awaitingRelease ? 0 : buttons;
    dy += steering;
    previous = state;
    const waiting = phase === 'gate-timeout' || phase === 'result';
    if (waiting) {
      // DOS keeps polling on the result screen, with motion and wind frozen.
      state = { ...state, tick: state.tick + 1 };
    } else if (phase === 'rollout') {
      state = stepSkiRollout(state);
      if (state.status === 'stopped') phase = stoppedPhase;
    } else {
      const input = sampleInput ? jump => {
        const controls = sampleInput(jump);
        buttons = Number(controls.left) + 2 * Number(controls.right);
        dx = 0;
        dy = controls.motionY;
        return controls;
      } : { left: Boolean(sampledButtons & 1), right: Boolean(sampledButtons & 2), motionY: dy };
      state = stepSkiJump(state, input);
      flight = advanceFlightStyle(flight, previous, state.motion);
      phase = state.motion.airborne ? 'flight' : state.phase === 1 ? 'ready' : 'inrun';
      if (state.finished && state.motion.touchedGround) {
        const score = evaluateJumpJudging(state, flight);
        result = { ...state.result, ...score, fell: state.animation.impact.fallType > 0, contactTick: state.tick };
        lastJudgeTick = result.disqualified ? state.tick - 30 : Math.max(...score.revealTicks);
        if (!result.fell && !result.disqualified && result.distance > hillRecord) {
          // The registered cup record branch calls Randomize after choosing the judges.
          recordSeed = dosTimeSeed(recordTime());
        }
        state = startSkiRollout(state, recordSeed ?? score.postResultSeed, { ...flight, cost: score.flightDeduction });
        phase = finishAtContact ? 'finished' : state.status === 'stopped' ? stoppedPhase : 'rollout';
      } else if (state.finished) {
        result = { ...state.result, marks: [], fell: false };
        phase = dismissResults && state.phase === 1 ? 'gate-timeout' : 'finished';
        // DSJ stores the timeout tick minus 30 in the last-judge field.
        // The shared result handler accepts input strictly after that field + 60.
        lastJudgeTick = state.tick - 30;
      }
    }
    if (dismissResults && result && state.tick > lastJudgeTick + 60 && ((!awaitingRelease && buttons) || confirm)) {
      dismissed = true;
      phase = 'finished';
    }
    const replayFrame = cpuInControl ? idleInput : frame;
    const buttonChanges = replayFrame.buttonChanges.filter((mask, index, changes) => mask !== (changes[index - 1] ?? held));
    const lastChange = buttonChanges.at(-1) ?? held;
    if (lastChange !== buttons) buttonChanges.push(buttons);
    const recorded = { tick: state.tick - 1, dx, dy, buttons, buttonChanges, ...(confirm && { confirm: true }),
      ...(replayFrame.rearm && { rearm: true }) };
    if (!waiting) frames.push(recorded);
    else if (dx || dy || buttonChanges.length || confirm || frame.rearm) {
      waitingFrames.push(recorded);
    }
    held = buttons;
    if (frames.length >= maxTicks) {
      result ??= { distance: 0, marks: [], total: 0, disqualified: true };
      phase = 'finished';
    }
    return phase !== 'finished';
  }

  function exportReplay() {
    const through = state.tick - 1;
    const wait = { through, frames: waitingFrames };
    const scoredAttempt = result?.contactTick !== undefined;
    return JSON.stringify({ format: replayFormat, version: replayVersion, hill: hill.id, seed,
      wind: wind && encodeWind(initialWind),
      ...(initialSkiWobble.some(value => value !== 0) && { skiWobble: initialSkiWobble }),
      ...(entryButtons && { entryButtons }),
      input: { version: 1, tickHz, frames },
      recordSeed,
      ...(scoredAttempt && finishAtContact && { finishAtContact: true }),
      ...(scoredAttempt && dismissed && { dismissal: wait }),
      ...(!scoredAttempt && through > frames.length && { timeout: wait }) });
  }

  return { step, exportReplay, get state() { return state; }, get previous() { return previous; },
    get phase() { return phase; }, get result() { return result; }, get ticks() { return state.tick - 1; }, get recordSeed() { return recordSeed; },
    // The stopped result loop advances the clock without drawing new marks or points.
    get lastMotionTick() { return frames.length + 1; }, get lastJudgeTick() { return lastJudgeTick; },
    get canDismissResult() { return dismissResults && Boolean(result) && phase !== 'finished' && state.tick >= lastJudgeTick + 60; } };
}

export function createCpuRun(hill, seed, profile, { wind, dismissResults, finishAtContact, entryButtons, skiWobble } = {}) {
  if (!Number.isFinite(profile?.takeoffTendency) || !Number.isFinite(profile.flightTendency)) {
    throw new Error('Start the hill before simulating a CPU jump.');
  }
  const initial = initializeCpuControls(profile, hill.kPoint, seed);
  let controller = initial.controller;
  return createRun(hill, initial.seed, {
    automaticGate: false,
    wind,
    dismissResults,
    finishAtContact,
    entryButtons,
    skiWobble,
    sampleInput(jump) {
      const sample = sampleCpuControls(controller, jump);
      controller = sample.controller;
      return sample;
    },
  });
}

export function createPracticeRun(hill, { entryButtons, clock = () => new Date(), skiWobble } = {}) {
  const wind = initializeWind(dosTimeSeed(clock()));
  return createRun(hill, dosTimeSeed(clock()), { automaticGate: false, wind, dismissResults: true, entryButtons, skiWobble });
}

export function createCupRun(hill, turn, time = new Date()) {
  const seed = dosTimeSeed(time);
  const wind = turn.wind ?? initializeWind(seed);
  return turn.cpu ? createCpuRun(hill, seed, turn.cpu, { wind, dismissResults: turn.watchOpponent === true,
    finishAtContact: turn.watchOpponent === false, entryButtons: turn.entryButtons, skiWobble: turn.skiWobble })
    : createRun(hill, seed, { automaticGate: false, wind, dismissResults: true,
      entryButtons: turn.entryButtons, hillRecord: turn.hillRecord ?? 0, skiWobble: turn.skiWobble });
}

function readControlFlags(frame, { confirm, rearm }) {
  if (confirm !== undefined && confirm !== true) throw new Error('Invalid replay confirmation.');
  if (rearm !== undefined && rearm !== true) throw new Error('Invalid replay button rearm.');
  return confirm || rearm ? { ...frame, ...(confirm && { confirm }), ...(rearm && { rearm }) } : frame;
}

function readResultInput(wait, input, name) {
  const { through, frames } = wait ?? {};
  if (!Number.isSafeInteger(through) || through < input.frames.length || !Array.isArray(frames)
    || (name === 'timeout' && through === input.frames.length)) {
    throw new Error(`Invalid replay ${name}.`);
  }
  let lastTick = input.frames.length;
  const compact = frames.map((frame, index) => {
    if (!Number.isSafeInteger(frame?.tick) || frame.tick <= lastTick || frame.tick > through) {
      throw new Error(`Invalid replay ${name}.`);
    }
    lastTick = frame.tick;
    return { ...frame, tick: input.frames.length + index + 1 };
  });
  const validated = decodeFixedTickReplay(JSON.stringify({ ...input, frames: [...input.frames, ...compact] }));
  const sparse = validated.frames.slice(input.frames.length).map((frame, index) => {
    const { tick } = frames[index];
    return [tick, readControlFlags({ ...frame, tick }, frames[index])];
  });
  return { through, frames: new Map(sparse) };
}

export function readReplay(json) {
  const replay = JSON.parse(json);
  if (![replayFormat, 'northline'].includes(replay?.format) || replay.version !== replayVersion) {
    throw new Error('Choose a Hill Size Deluxe replay file.');
  }
  const hill = hills.find(candidate => candidate.id === replay.hill);
  if (!hill || !Number.isInteger(replay.seed) || replay.seed < 0 || replay.seed > 0xffffffff) throw new Error('Invalid hill or seed.');
  const { entryButtons = 0 } = replay;
  if (!Number.isInteger(entryButtons) || entryButtons < 0 || entryButtons > 3) throw new Error('Invalid gate button state.');
  const { skiWobble } = replay;
  if (skiWobble !== undefined && (!Array.isArray(skiWobble) || skiWobble.length !== 2
      || !skiWobble.every(value => Number.isFinite(value) && value >= 0 && Math.fround(value) === value))) {
    throw new Error('Invalid replay ski wobble.');
  }
  const { finishAtContact } = replay;
  if (finishAtContact !== undefined && finishAtContact !== true) throw new Error('Invalid replay contact ending.');
  const { recordSeed } = replay;
  if (recordSeed !== undefined && (!Number.isInteger(recordSeed) || recordSeed < 0 || recordSeed > 0xffffffff)) {
    throw new Error('Invalid hill record seed.');
  }
  const input = decodeFixedTickReplay(JSON.stringify(replay.input));
  if (input.frames.length < 1 || input.frames.length > maxTicks) throw new Error('Invalid replay duration.');
  const wind = replay.wind === undefined ? undefined : decodeWind(replay.wind);
  const timeout = replay.timeout === undefined ? undefined : readResultInput(replay.timeout, input, 'timeout');
  const dismissal = replay.dismissal === undefined ? undefined : readResultInput(replay.dismissal, input, 'dismissal');
  if ((timeout && dismissal) || (finishAtContact && (timeout || dismissal))) throw new Error('Invalid replay ending.');
  const frames = input.frames.map((frame, index) => readControlFlags(frame, replay.input.frames[index]));
  return { hill, seed: replay.seed, frames, ...(entryButtons && { entryButtons }), ...(wind && { wind }),
    ...(skiWobble && { skiWobble }),
    ...(timeout && { timeout }), ...(dismissal && { dismissal }), ...(finishAtContact && { finishAtContact }),
    ...(recordSeed !== undefined && { recordSeed }) };
}

export function replayInput(replay, tick, held) {
  if (tick <= replay.frames.length) return replay.frames[tick - 1];
  if (tick <= replay.timeout?.through) return replay.timeout.frames.get(tick) ?? { ...idleInput, buttons: held };
  if (replay.dismissal || replay.finishAtContact) return idleInput;
}

export function gateSignal({ tick, phase, gateSeconds }) {
  // DOS draws the gate light from the remaining countdown and the guest tick.
  // EXE 0x157b7–0x15918.
  if (phase !== 1) return '';
  if (tick === 1) return 'off';
  if (gateSeconds === 16 || gateSeconds <= 0) return 'red';
  return gateSeconds > 10 || tick % tickHz < 25 ? 'green' : 'off';
}

export function resultPresentation(result, lastJudgeTick, displayTick) {
  // EXE 0x15bf0–0x15d4a and 0x1c4cc–0x1c576.
  const finalized = displayTick >= lastJudgeTick + 45;
  const marks = result.disqualified ? [] : result.revealTicks.map((revealTick, index) => {
    if (displayTick <= revealTick) return 'pending';
    if (!finalized) return 'provisional';
    return result.counted[index] ? 'counted' : 'discarded';
  });
  return { marks, showPoints: displayTick >= lastJudgeTick + 50 };
}

export function timingCue(run, hill, leftKey = 'Z') {
  const { state, phase } = run;
  const { x, height, speed, velocityX, velocityDown, surfaceAngle } = state.motion;
  if (phase === 'ready') return { label: 'Ready at the gate', action: 'Start your jump' };
  if (phase === 'inrun') {
    if (state.phase >= 4) return { label: 'Takeoff', action: 'Hold both controls through the lip' };
    const seconds = (hill.geometry.takeoffX - x) / Math.max(1, speed * Math.cos(surfaceAngle));
    if (state.phase === 3 && seconds <= 0.22) return { label: 'Takeoff now', action: `Press ${leftKey} + X together`, highlight: true };
    if (state.phase === 3 && seconds <= 0.65) return { label: 'Approaching the lip', action: `Get ready to press ${leftKey} + X` };
    return { label: 'Inrun', action: 'Wait for the takeoff cue' };
  }
  if (phase === 'flight') {
    if (state.phase <= 6) return { label: 'Airborne', action: 'Release both takeoff controls' };
    if (state.phase >= 8) return { label: 'Landing', action: 'Hold your landing position' };
    const closure = velocityDown + velocityX * hill.geometry.surfaceSlope(x);
    const seconds = (height - hill.geometry.surfaceHeight(x)) / Math.max(0.1, closure);
    if (closure > 0 && seconds < 0.37) return { label: 'Land now', action: `Press ${leftKey} or X for a telemark`, highlight: true };
    if (closure > 0 && seconds < 0.75) return { label: 'Flight', action: 'Get ready to land' };
    if (state.pose > practicePose + 0.09) return { label: 'Flight', action: 'Tap ↓ or move the mouse down' };
    if (state.pose < practicePose - 0.09) return { label: 'Flight', action: 'Tap ↑ or move the mouse up' };
    return { label: 'Flight', action: 'Hold this pitch' };
  }
  if (phase === 'rollout') return { label: run.result.fell ? 'Fall' : 'Rollout', action: 'Waiting for full stop' };
  if (phase === 'result') return { label: 'Jump complete', action: 'Press either jump control or choose Continue' };
  if (phase === 'gate-timeout') return { label: 'Gate time expired', action: 'Press either jump control or choose Continue' };
  return { label: 'Jump complete', action: 'Start another jump or watch the replay' };
}

export function demoInput(run, hill, held) {
  const { state, phase } = run;
  const { x, height, speed, velocityX, velocityDown, surfaceAngle } = state.motion;
  let buttons = 0;
  let dy = 0;
  if (phase === 'inrun') {
    const time = (hill.geometry.takeoffX - x) / Math.max(1, speed * Math.cos(surfaceAngle));
    if (state.phase === 4 || (state.phase === 3 && time <= 0.18)) buttons = 3;
  }
  if (phase === 'flight' && state.phase === 7) {
    dy = Math.round((state.pose - practicePose) / (1.5 / tickHz));
    const closure = velocityDown + velocityX * hill.geometry.surfaceSlope(x);
    if (closure > 0 && (height - hill.geometry.surfaceHeight(x)) / closure < 0.36) buttons = 1;
  }
  return { buttons, dx: 0, dy, buttonChanges: buttons === held ? [] : [buttons] };
}
