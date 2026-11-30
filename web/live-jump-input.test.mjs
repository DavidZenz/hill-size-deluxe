import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tickHz } from '../analysis/fixed-tick-input.mjs';
import { defaultHill } from './hills.mjs';
import { createLiveJumpInput } from './live-jump-input.mjs';
import { createRun, readReplay } from './simulation.mjs';

test('mouse and keyboard steering stay aligned when catch-up stops early', () => {
  const input = createLiveJumpInput();
  const firstBoundary = 1000 / tickHz;
  input.recordPitch(firstBoundary, 2, true);
  input.recordPitch(firstBoundary + 0.01, 1, true);
  input.recordButton(firstBoundary + 0.02, 2, true);
  input.recordMove(firstBoundary + 0.03, 7, -6);
  input.releasePitch(30);

  const sampled = [];
  input.advanceTo(7_200_000, (frame, pitch) => {
    sampled.push({ frame, pitch });
    return false;
  });
  assert.equal(sampled.length, 1);

  input.advanceTo(43, (frame, pitch) => sampled.push({ frame, pitch }));
  assert.deepEqual(sampled, [
    { frame: { tick: 1, dx: 0, dy: 0, buttons: 0, buttonChanges: [] }, pitch: 1 },
    { frame: { tick: 2, dx: 7, dy: -6, buttons: 2, buttonChanges: [2] }, pitch: 0 },
    { frame: { tick: 3, dx: 0, dy: 0, buttons: 2, buttonChanges: [] }, pitch: 0 },
  ]);
});

test('live recordings match through full stop at 60 Hz, 144 Hz and after a long stall', () => {
  const seed = 525;
  function record(renderHz) {
    const input = createLiveJumpInput();
    const run = createRun(defaultHill, seed);
    const at = (tick, offset = 0) => tick * 1000 / tickHz + offset;
    input.recordButton(at(463, -0.01), 2, true);
    input.recordButton(at(463, 0.01), 1, true);
    input.recordButton(at(477), 1, false);
    input.recordButton(at(477), 2, false);
    input.recordPitch(at(478), 2, true);
    input.recordMove(at(485), 1, 2);
    input.recordPitch(at(487), 2, false);
    input.recordButton(at(755), 1, true);
    input.recordButton(at(757), 1, false);

    if (renderHz) {
      let paint = 1;
      while (run.phase !== 'finished') input.advanceTo(1000 * paint++ / renderHz, run.step);
    } else {
      input.advanceTo(7_200_000, run.step);
    }
    assert.equal(run.state.status, 'stopped');
    assert.equal(run.result.fell, false);
    return { replay: run.exportReplay(), state: run.state, result: run.result };
  }
  const regular = record(60);
  assert.deepEqual(record(144), regular);
  assert.deepEqual(record(0), regular);
  const replay = readReplay(regular.replay);
  assert.deepEqual(replay.frames[462].buttonChanges, [2]);
  assert.deepEqual(replay.frames[463].buttonChanges, [3]);
  assert.equal(replay.frames[484].dy, 3);
});
