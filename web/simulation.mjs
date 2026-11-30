import { decodeFixedTickReplay, tickHz } from '../analysis/fixed-tick-input.mjs';
import { createSkiJump, stepSkiJump } from '../analysis/ski-jump.mjs';
import { advanceFlightStyle, evaluateJumpJudging } from '../analysis/jump-judging.mjs';
import { startSkiRollout, stepSkiRollout } from '../analysis/ski-rollout.mjs';
import { initializeCpuControls, sampleCpuControls } from '../analysis/cpu-controls.mjs';
import { decodeWind, dosTimeSeed, encodeWind, initializeWind } from '../analysis/wind.mjs';
import { hills } from './hills.mjs';

export const gateTick = 65;
const maxTicks = 4_200;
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

export function createRun(hill, seed, { automaticGate = true, sampleInput, wind } = {}) {
  const initialWind = wind ? { ...wind, seed } : practiceWind(seed);
  let state = createSkiJump(initialWind, hill.geometry);
  let flight = { cost: 0, airSeconds: 0, prepSeconds: 0 };
  let previous = state;
  let result = null;
  let phase = 'ready';
  let held = 0;
  const frames = [];

  function step(frame = idleInput, steering = 0) {
    if (phase === 'finished') return false;
    let { buttons, dx, dy } = frame;
    if (automaticGate && state.tick === gateTick - 1) buttons |= 1;
    dy += steering;
    previous = state;
    if (phase === 'rollout') {
      state = stepSkiRollout(state);
      if (state.status === 'stopped') phase = 'finished';
    } else {
      const input = sampleInput ? jump => {
        const controls = sampleInput(jump);
        buttons = Number(controls.left) + 2 * Number(controls.right);
        dy = controls.motionY;
        return controls;
      } : { left: Boolean(buttons & 1), right: Boolean(buttons & 2), motionY: dy };
      state = stepSkiJump(state, input);
      flight = advanceFlightStyle(flight, previous, state.motion);
      phase = state.motion.airborne ? 'flight' : state.phase === 1 ? 'ready' : 'inrun';
      if (state.finished && state.motion.touchedGround) {
        const score = evaluateJumpJudging(state, flight);
        result = { ...state.result, ...score, fell: state.animation.impact.fallType > 0, contactTick: state.tick };
        state = startSkiRollout(state, score.postResultSeed, { ...flight, cost: score.flightDeduction });
        phase = state.status === 'stopped' ? 'finished' : 'rollout';
      } else if (state.finished) {
        result = { ...state.result, marks: [], fell: false };
        phase = 'finished';
      }
    }
    const buttonChanges = frame.buttonChanges.filter((mask, index, changes) => mask !== (changes[index - 1] ?? held));
    const lastChange = buttonChanges.at(-1) ?? held;
    if (lastChange !== buttons) buttonChanges.push(buttons);
    frames.push({ tick: frames.length + 1, dx, dy, buttons, buttonChanges });
    held = buttons;
    if (frames.length >= maxTicks) {
      result ??= { distance: 0, marks: [], total: 0, disqualified: true };
      phase = 'finished';
    }
    return phase !== 'finished';
  }

  function exportReplay() {
    return JSON.stringify({ format: 'northline', version: replayVersion, hill: hill.id, seed,
      wind: wind && encodeWind(initialWind),
      input: { version: 1, tickHz, frames } });
  }

  return { step, exportReplay, get state() { return state; }, get previous() { return previous; },
    get phase() { return phase; }, get result() { return result; }, get ticks() { return frames.length; } };
}

export function createCpuRun(hill, seed, profile, { wind } = {}) {
  const initial = initializeCpuControls(profile, hill.kPoint, seed);
  let controller = initial.controller;
  return createRun(hill, initial.seed, {
    automaticGate: false,
    wind,
    sampleInput(jump) {
      const sample = sampleCpuControls(controller, jump);
      controller = sample.controller;
      return sample;
    },
  });
}

export function createCupRun(hill, turn, time = new Date()) {
  const seed = dosTimeSeed(time);
  const wind = turn.wind ?? initializeWind(seed);
  return turn.cpu ? createCpuRun(hill, seed, turn.cpu, { wind })
    : createRun(hill, seed, { automaticGate: false, wind });
}

export function readReplay(json) {
  const replay = JSON.parse(json);
  if (replay?.format !== 'northline' || replay.version !== replayVersion) throw new Error('Choose a Northline replay file.');
  const hill = hills.find(candidate => candidate.id === replay.hill);
  if (!hill || !Number.isInteger(replay.seed) || replay.seed < 0 || replay.seed > 0xffffffff) throw new Error('Invalid hill or seed.');
  const input = decodeFixedTickReplay(JSON.stringify(replay.input));
  if (input.frames.length < 1 || input.frames.length > maxTicks) throw new Error('Invalid replay duration.');
  const wind = replay.wind === undefined ? undefined : decodeWind(replay.wind);
  return { hill, seed: replay.seed, frames: input.frames, ...(wind && { wind }) };
}

export function timingCue(run, hill) {
  const { state, phase } = run;
  const { x, height, speed, velocityX, velocityDown, surfaceAngle } = state.motion;
  if (phase === 'ready') return { label: 'Ready at the gate', action: 'Start your jump' };
  if (phase === 'inrun') {
    if (state.phase >= 4) return { label: 'Takeoff', action: 'Hold both controls through the lip' };
    const seconds = (hill.geometry.takeoffX - x) / Math.max(1, speed * Math.cos(surfaceAngle));
    if (state.phase === 3 && seconds <= 0.22) return { label: 'Takeoff now', action: 'Press Z + X together', highlight: true };
    if (state.phase === 3 && seconds <= 0.65) return { label: 'Approaching the lip', action: 'Get ready to press Z + X' };
    return { label: 'Inrun', action: 'Wait for the takeoff cue' };
  }
  if (phase === 'flight') {
    if (state.phase <= 6) return { label: 'Airborne', action: 'Release both takeoff controls' };
    if (state.phase >= 8) return { label: 'Landing', action: 'Hold your landing position' };
    const closure = velocityDown + velocityX * hill.geometry.surfaceSlope(x);
    const seconds = (height - hill.geometry.surfaceHeight(x)) / Math.max(0.1, closure);
    if (closure > 0 && seconds < 0.37) return { label: 'Land now', action: 'Press Z or X for a telemark', highlight: true };
    if (closure > 0 && seconds < 0.75) return { label: 'Flight', action: 'Get ready to land' };
    if (state.pose > practicePose + 0.09) return { label: 'Flight', action: 'Tap ↓ or move the mouse down' };
    if (state.pose < practicePose - 0.09) return { label: 'Flight', action: 'Tap ↑ or move the mouse up' };
    return { label: 'Flight', action: 'Hold this pitch' };
  }
  if (phase === 'rollout') return { label: run.result.fell ? 'Fall' : 'Rollout', action: 'Waiting for full stop' };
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
