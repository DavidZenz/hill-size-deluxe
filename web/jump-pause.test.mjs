import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { finlandK105 } from '../analysis/finland-k105.mjs';
import { tickHz } from '../analysis/fixed-tick-input.mjs';
import { decodeWind, encodeWind } from '../analysis/wind.mjs';
import { defaultHill } from './hills.mjs';
import { createLiveJumpInput } from './live-jump-input.mjs';
import { createPracticeRun, createRun, readReplay, replayInput } from './simulation.mjs';

const data = JSON.parse(gunzipSync(readFileSync(new URL('../analysis/fixtures/dos-jump-pause.json.gz', import.meta.url))));
const hill = { ...defaultHill, geometry: finlandK105 };
const clock = tick => (tick - 1) * 1000 / tickHz;

function nativeFields(state) {
  return [state.tick, state.phase, state.gateSeconds, state.motion.x, state.motion.speed,
    state.wind.seed, ...encodeWind(state.wind)];
}

test('a resumed Practice jump matches DOS while held controls are suppressed and when the gate launches', () => {
  const { paused, frozen, rows, inputs, dispatch, exitTick, exitMenu } = data.practice;
  assert.deepEqual(frozen, paused);
  assert.equal(exitTick, 170);
  assert.equal(exitMenu, 'a16f88561ab2');
  const [, , , , , seed, ...windBits] = rows[0];
  const options = { automaticGate: false, wind: decodeWind(windBits) };
  const run = createRun(hill, seed, options);
  const source = createLiveJumpInput();
  const observed = new Map(rows.map(row => [row[0], row]));
  const pauseTick = paused[0];
  const released = inputs.findIndex(([buttons], index) => index + 2 > pauseTick && buttons === 0) + 2;
  const pushedOff = inputs.findIndex(([buttons]) => buttons === 1) + 2;
  const leftReleased = inputs.findIndex(([buttons], index) => index + 2 > pushedOff && buttons === 0) + 2;
  assert.ok(released > pauseTick);
  assert.ok(pushedOff > released);

  const button = (tick, mask, down) => source.recordButton(clock(tick) - 1, mask, down);
  const through = tick => source.advanceTo(clock(tick), run.step);
  for (let tick = 2; tick <= inputs.length + 1; tick++) {
    if (tick === pauseTick + 1) {
      assert.deepEqual(nativeFields(run.state), paused);
      source.resume();
      button(tick, 1, true);
    }
    // These changes occurred while the native latch held, so neither reached the jumper.
    for (const [sentAt, index, down] of dispatch.slice(0, 3)) {
      if (tick === sentAt + 1) button(tick, index + 1, down);
    }
    if (tick === released) {
      button(tick, 1, false);
      button(tick, 2, false);
    }
    if (tick === pushedOff) button(tick, 1, true);
    if (tick === leftReleased) button(tick, 1, false);
    through(tick);
    const [nativeButtons, dy] = inputs[tick - 2];
    assert.equal(dy, 0);
    if (nativeButtons & 4) assert.equal(run.phase, 'ready');
    if (observed.has(tick)) assert.deepEqual(nativeFields(run.state), observed.get(tick), `DOS tick ${tick}`);
    if (tick >= pauseTick + 1 && tick < pushedOff) assert.equal(run.phase, 'ready');
    if (tick === pushedOff) assert.equal(run.phase, 'inrun');
  }
  const replay = readReplay(run.exportReplay());
  const marker = replay.frames.find(frame => frame.rearm);
  assert.deepEqual([marker.tick, marker.buttons], [pauseTick, 1]);
  const playback = createRun(hill, replay.seed, { ...options, wind: replay.wind });
  for (const frame of replay.frames) playback.step(frame);
  assert.deepEqual(playback.state, run.state);
});

test('a resume marker survives a frozen result and held buttons do not dismiss the timeout', () => {
  const run = createPracticeRun(defaultHill);
  const source = createLiveJumpInput();
  source.advanceTo(clock(1085), run.step);
  assert.equal(run.phase, 'gate-timeout');
  source.resume();
  source.recordButton(clock(1086) - 1, 2, true);
  source.advanceTo(clock(1120), run.step);
  assert.equal(run.phase, 'gate-timeout');
  source.recordButton(clock(1121) - 1, 2, false);
  source.recordButton(clock(1122) - 1, 2, true);
  source.advanceTo(clock(1122), run.step);
  assert.equal(run.phase, 'finished');

  const exported = run.exportReplay();
  const replay = readReplay(exported);
  const playback = createRun(defaultHill, replay.seed, { automaticGate: false, wind: replay.wind, dismissResults: true });
  let held = 0;
  for (let tick = 1; tick <= replay.timeout.through; tick++) {
    const frame = replayInput(replay, tick, held);
    held = frame.buttons;
    playback.step(frame, 0, frame.confirm);
  }
  assert.equal(replay.timeout.frames.get(1085).rearm, true);
  assert.equal(playback.phase, 'finished');
  assert.deepEqual(playback.state, run.state);
  const invalid = JSON.parse(exported);
  invalid.timeout.frames[0].rearm = 1;
  assert.throws(() => readReplay(JSON.stringify(invalid)), /Invalid replay button rearm/);
});
