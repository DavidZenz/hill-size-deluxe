import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hills } from './hills.mjs';
import { createRun, demoInput, readReplay } from './simulation.mjs';

const seed = 502;

test('the original roster spans K50 to K250 with unique hill IDs', () => {
  assert.equal(hills.length, 32);
  assert.equal(new Set(hills.map(hill => hill.id)).size, hills.length);
  assert.equal(hills[0].kPoint, 50);
  assert.equal(hills.at(-1).kPoint, 250);
  for (const hill of hills) {
    assert.ok(hill.kPointX > hill.geometry.takeoffX && hill.kPointX < hill.finishX);
    assert.ok(Math.abs(hill.geometry.measureLanding(hill.kPointX, 0).distance - hill.kPoint) < 0.011);
  }
});

for (const hill of hills) {
  for (const prepareLanding of [true, false]) {
    test(`${hill.name} K${hill.kPoint} reproduces a ${prepareLanding ? 'clean landing' : 'fall'} through full stop`, () => {
      const run = createRun(hill, seed);
      const expected = [];
      let held = 0;
      while (run.phase !== 'finished') {
        const demo = demoInput(run, hill, held);
        const buttons = !prepareLanding && run.phase === 'flight' ? 0 : demo.buttons;
        run.step({
          buttons, dx: 0, dy: prepareLanding ? demo.dy : 0,
          buttonChanges: buttons === held ? [] : [buttons],
        });
        held = buttons;
        expected.push(run.state);
      }
      assert.equal(run.result.disqualified, undefined);
      assert.equal(run.result.fell, !prepareLanding);
      assert.equal(run.state.status, 'stopped');
      assert.ok(run.ticks > run.result.contactTick);
      assert.equal(run.result.marks.length, 5);

      const replay = readReplay(run.exportReplay());
      assert.equal(replay.hill, hill);
      const playback = createRun(replay.hill, replay.seed, { automaticGate: false });
      for (const [index, frame] of replay.frames.entries()) {
        playback.step(frame);
        assert.deepEqual(playback.state, expected[index], `tick ${frame.tick}`);
      }
      assert.equal(playback.phase, 'finished');
      assert.deepEqual(playback.result, run.result);
    });
  }
}

test('replay import requires a known hill, a valid seed and 70 Hz input', () => {
  const run = createRun(hills[0], seed);
  run.step({ buttons: 0, dx: 0, dy: 0, buttonChanges: [] }, 1);
  const json = JSON.parse(run.exportReplay());
  assert.equal(readReplay(JSON.stringify(json)).frames[0].dy, 1);
  assert.throws(() => readReplay(JSON.stringify({ ...json, hill: 'missing' })), /Invalid hill or seed/);
  assert.throws(() => readReplay(JSON.stringify({ ...json, seed: -1 })), /Invalid hill or seed/);
  assert.throws(() => readReplay(JSON.stringify({ ...json, input: { ...json.input, tickHz: 60 } })), /Unsupported fixed-tick replay/);
  assert.equal(readReplay(JSON.stringify(json)).skiWobble, undefined);
  for (const skiWobble of [null, [0], [0, -1], [0, 0.1], [0, '0']]) {
    assert.throws(() => readReplay(JSON.stringify({ ...json, skiWobble })), /Invalid replay ski wobble/);
  }
});

test('new replay files use the Hill Size Deluxe format and legacy recordings still play', () => {
  const run = createRun(hills[0], seed);
  run.step();
  const json = JSON.parse(run.exportReplay());
  assert.equal(json.format, 'hill-size-deluxe');
  const original = readReplay(JSON.stringify(json));
  assert.deepEqual(readReplay(JSON.stringify({ ...json, format: 'northline' })), original);
  assert.throws(() => readReplay(JSON.stringify({ ...json, format: 'other' })), /Choose a Hill Size Deluxe replay file/);
});
