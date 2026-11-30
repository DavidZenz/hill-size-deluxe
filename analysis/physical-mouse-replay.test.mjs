import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { comparePracticeRollout } from './finland-live-compare.mjs';
import { decodeFixedTickReplay } from './fixed-tick-input.mjs';
import { encodeDosPracticeReplay } from './practice-replay.mjs';
import { decodeReplay } from './replay.mjs';

const fixture = name => new URL(`./fixtures/${name}`, import.meta.url);
const readCapture = name => JSON.parse(gunzipSync(readFileSync(fixture(name))));

test('a native trackpad secondary click stays held and releases in Chromium and DOS', () => {
  const capture = readCapture('finland-k105-native-trackpad-right-hold.json.gz');
  assert.equal(capture.source, 'interactive-pointer-lock');
  const edges = capture.events.filter(event => event.type !== 'mousemove');
  assert.deepEqual(edges.map(({ button, down }) => [button, down]), [[1, true], [1, false]]);
  assert.ok(edges[1].timeMs - edges[0].timeMs >= 1000);

  const frames = decodeFixedTickReplay(capture.browser.replay).frames;
  assert.equal(frames.length, 420);
  for (const { tick, buttons } of frames) {
    assert.equal(buttons, tick >= 54 && tick < 204 ? 2 : 0, `browser mask on tick ${tick}`);
  }

  const observed = new Set();
  for (const [, drawing, , tick, , left, right] of capture.dos) {
    if (!drawing) continue;
    observed.add(tick);
    assert.equal(left, 0, `DOS left button on tick ${tick}`);
    assert.equal(right, tick >= 96 && tick < 146 ? 1 : 0, `DOS right button on tick ${tick}`);
  }
  assert.deepEqual([...observed], Array.from({ length: 144 }, (_, index) => index + 77));
});

test('recorded physical mouse input exports a Finland replay that matches native DOS through stop', () => {
  const hardware = readCapture('finland-k105-physical-mouse-02.json.gz');
  const native = readCapture('finland-k105-physical-replay-dos.json.gz');
  const example = decodeReplay(readFileSync(new URL('../EXAMPLE.RPL', import.meta.url)));
  assert.equal(hardware.source, 'interactive-pointer-lock');

  // Use the shipped replay for the gate and takeoff. The physical stream
  // starts immediately after the takeoff controls have been released.
  let held = 0;
  const prefix = Array.from({ length: native.firstHardwareTick - 2 }, (_, index) => {
    const { left, right } = example.inputAt(index + 2);
    const buttons = left | (right << 1);
    const buttonChanges = buttons === held ? [] : [buttons];
    held = buttons;
    return { tick: index + 1, dx: 0, dy: 0, buttons, buttonChanges };
  });
  assert.equal(held, 0);
  const recording = decodeFixedTickReplay(hardware.browser.replay);
  const frames = prefix.concat(recording.frames.map(frame => ({ ...frame, tick: frame.tick + prefix.length })));
  const bytes = encodeDosPracticeReplay(JSON.stringify({ ...recording, frames }), example);
  assert.deepEqual(Buffer.from(bytes), Buffer.from(native.replay, 'base64'));
  const replay = decodeReplay(bytes);
  assert.equal(replay.landingLeftTick, 453);

  const rows = native.samples.map(sample => Object.fromEntries(native.columns.map((name, index) => [name, sample[index]])));
  let movementTicks = 0;
  for (const { tick, left, right, motion_y } of rows) {
    assert.deepEqual(replay.inputAt(tick), { left, right, motionY: motion_y }, `DOS controls on tick ${tick}`);
    if (motion_y) {
      assert.equal(motion_y, frames[tick - 2].dy, `physical movement on tick ${tick}`);
      movementTicks++;
    }
  }
  assert.equal(movementTicks, 75);
  const result = comparePracticeRollout('physical mouse replay', rows);
  assert.equal(result.status, 'match', JSON.stringify(result.firstDifference));
  assert.equal(result.dos.contact.tick, 546);
  assert.equal(result.dos.contact.distance.toFixed(2), '50.60');
  assert.equal(result.dosContactFlags.fallType, 2);
  assert.deepEqual(result.score.marks, [5.5, 6.5, 7, 5.5, 6.5]);
  assert.equal(result.score.total, -19.5);
  assert.equal(result.stopTick, 1274);
});
