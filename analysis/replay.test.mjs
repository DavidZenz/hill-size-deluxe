import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { decodeReplay, encodeDosReplayFromFixedTicks, makeSingleButtonTakeoffProbe, makeTakeoffTimingProbe,
  makeFinlandStressProbe } from './replay.mjs';
import { createFixedTickInput, tickHz } from './fixed-tick-input.mjs';

const file = readFileSync(new URL('../EXAMPLE.RPL', import.meta.url));
const fixture = readFileSync(new URL('./fixtures/finland-k105-example.csv', import.meta.url), 'utf8');
const [header, ...rows] = fixture.trim().split(/\r?\n/);
const fields = header.split(',');
const observed = rows.map(line => {
  const values = line.split(',');
  return Object.fromEntries(fields.map((name, i) => [name, Number(values[i])]));
});

function recordThrough(lastTick, sample) {
  const input = createFixedTickInput(0);
  let held = 0;
  for (let tick = 2; tick <= lastTick; tick++) {
    const { left = 0, right = 0, motionY = 0 } = sample(tick);
    const buttons = left | (right << 1);
    const time = (tick - 1.5) * 1000 / tickHz;
    for (const mask of [1, 2]) {
      if ((buttons ^ held) & mask) input.recordButton(time, mask, Boolean(buttons & mask));
    }
    if (motionY) input.recordMove(time, 0, motionY);
    held = buttons;
  }
  input.advanceTo((lastTick - 1) * 1000 / tickHz);
  return input.exportReplay();
}

test('Finland replay restores original starting wind, seed and event ticks', () => {
  const replay = decodeReplay(file);
  const initial = observed[0];
  assert.equal(replay.hillId, 1);
  assert.equal(replay.distanceText, '109.25');
  assert.equal(replay.snow, 0);
  assert.deepEqual(replay.wind, {
    x: initial.wind_x, y: initial.wind_y, variation: initial.wind_scale,
    speed: initial.wind_magnitude, angle: initial.wind_angle, seed: initial.rng,
  });
  assert.deepEqual([
    replay.startTick, replay.takeoffTick, replay.motionStartTick,
    replay.landingLeftTick, replay.landingRightTick, replay.motionEndTick,
  ], [65, 336, 349, 0, 672, 693]);
});

test('decoded left, right and signed vertical motion agree at all 699 observed ticks', () => {
  const replay = decodeReplay(file);
  assert.equal(observed.length, 699);
  for (const sample of observed) {
    assert.deepEqual(replay.inputAt(sample.tick), {
      left: sample.left, right: sample.right, motionY: sample.motion_y,
    }, 'original controls at tick ' + sample.tick);
  }
});

test('detects truncation and damaged payloads before exposing controls', () => {
  assert.throws(() => decodeReplay(file.subarray(1)), /1222-byte/);
  const damaged = Uint8Array.from(file);
  damaged[300] ^= 1;
  assert.throws(() => decodeReplay(damaged), /checksum/);
});

test('single-button probe changes only right-button input on the 13 takeoff ticks', () => {
  const original = decodeReplay(file);
  const variant = decodeReplay(makeSingleButtonTakeoffProbe(file));
  assert.deepEqual(variant.wind, original.wind);
  assert.equal(variant.distanceText, original.distanceText);
  for (let tick = 2; tick <= 700; tick++) {
    const expected = original.inputAt(tick);
    if (tick >= 336 && tick <= 348) expected.right = 0;
    assert.deepEqual(variant.inputAt(tick), expected, 'probe input at tick ' + tick);
  }
});

test('timing probes change only the takeoff button samples', () => {
  const original = decodeReplay(file);
  assert.deepEqual(Buffer.from(makeTakeoffTimingProbe(file, 336, 0)), file);
  for (const [start, delay] of [[322, 0], [335, 1], [353, 3]]) {
    const probe = decodeReplay(makeTakeoffTimingProbe(file, start, delay));
    assert.deepEqual(probe.wind, original.wind);
    for (let tick = 2; tick <= 700; tick++) {
      const expected = original.inputAt(tick);
      if (tick >= 322 && tick < 366) {
        const inHold = tick >= start && tick < start + 13;
        expected.left = Number(inHold);
        expected.right = Number(inHold && tick >= start + delay);
      }
      assert.deepEqual(probe.inputAt(tick), expected, 'probe input at tick ' + tick);
    }
  }
});

test('stress replays preserve the seed and isolate their intended input changes', () => {
  const original = decodeReplay(file);
  for (const name of ['missed-takeoff', 'strong-headwind', 'strong-tailwind', 'pitch-up', 'pitch-down']) {
    const probe = decodeReplay(makeFinlandStressProbe(file, name));
    assert.equal(probe.wind.seed, original.wind.seed);
    assert.equal(probe.hillId, original.hillId);
    if (name.startsWith('strong-')) {
      assert.equal(probe.wind.x, name === 'strong-headwind' ? -6 : 6);
      assert.equal(probe.wind.variation, 0.75);
      assert.ok(probe.wind.speed > 6);
    } else {
      assert.deepEqual(probe.wind, original.wind);
    }
    for (let tick = 2; tick <= 700; tick++) {
      const expected = original.inputAt(tick);
      if (name === 'missed-takeoff' && tick > original.startTick) expected.left = expected.right = 0;
      if (name.startsWith('pitch-') && tick >= 349 && tick <= 379) {
        expected.motionY = name === 'pitch-up' ? -128 : 127;
      }
      assert.deepEqual(probe.inputAt(tick), expected, name + ', tick ' + tick);
    }
  }
});

test('DOS exports reconstruct every browser input sample in the clean and one-button recordings', () => {
  for (const [bytes, contact, stop, distanceText] of [
    [file, 693, 1131, '109.25'],
    [makeSingleButtonTakeoffProbe(file), 529, 1205, '54.59'],
  ]) {
    const source = decodeReplay(bytes);
    const sample = tick => tick <= contact ? source.inputAt(tick) : { left: 0, right: 0, motionY: 0 };
    const original = recordThrough(stop, sample);
    const encoded = encodeDosReplayFromFixedTicks(original, { ...source, distanceText });
    const replay = decodeReplay(encoded);
    assert.equal(encoded.length, 1222);
    assert.deepEqual(replay.wind, source.wind);
    assert.deepEqual(replay.windTail, source.windTail);
    assert.equal(replay.hillId, source.hillId);
    assert.equal(replay.distanceText, distanceText);
    assert.equal(replay.snow, source.snow);
    for (let tick = 2; tick <= stop; tick++) {
      assert.deepEqual(replay.inputAt(tick), sample(tick), `DOS tick ${tick}`);
    }
  }
});

test('a single right-only sample fits the separate pulse slot', () => {
  const source = decodeReplay(file);
  const sample = tick => ({ left: Number(tick === 65 || tick === 402), right: Number(tick === 337),
    motionY: tick === 349 ? -128 : tick === 350 ? 127 : 0 });
  const replay = decodeReplay(encodeDosReplayFromFixedTicks(recordThrough(420, sample), source));
  assert.equal(replay.landingRightTick, 337);
  for (let tick = 2; tick <= 420; tick++) assert.deepEqual(replay.inputAt(tick), sample(tick), `DOS tick ${tick}`);
});

test('live DOS export clamps the total per tick and preserves the raw browser recording', () => {
  const source = decodeReplay(file);
  const input = createFixedTickInput(0);
  const moves = [[127], [128], [-128], [-129], [200, -190], [100, 60], [-110, -40]];
  for (const [index, deltas] of moves.entries()) {
    for (const dy of deltas) input.recordMove((index + 0.5) * 1000 / tickHz, 0, dy);
  }
  input.advanceTo(moves.length * 1000 / tickHz);
  const raw = input.exportReplay();
  const replay = decodeReplay(encodeDosReplayFromFixedTicks(raw, { ...source, sampleLiveMouse: true }));
  assert.deepEqual(moves.map((_, index) => replay.inputAt(index + 2).motionY), [127, 127, -128, -128, 10, 127, -128]);
  assert.deepEqual(JSON.parse(raw).frames.map(frame => frame.dy), [127, 128, -128, -129, 10, 160, -150]);
  assert.equal(input.exportReplay(), raw);
});

test('DOS export rejects unrepresentable held buttons and vertical motion', () => {
  const source = decodeReplay(file);
  const staggered = recordThrough(350, tick => ({ right: Number(tick === 337 || tick === 338) }));
  assert.throws(() => encodeDosReplayFromFixedTicks(staggered, source), /right button at DOS tick 338/);
  const largeDelta = recordThrough(350, tick => ({ motionY: tick === 349 ? 128 : 0 }));
  assert.throws(() => encodeDosReplayFromFixedTicks(largeDelta, source), /vertical count at DOS tick 349/);
  const longSpan = recordThrough(1051, tick => ({ motionY: tick === 2 || tick === 1051 ? 1 : 0 }));
  assert.throws(() => encodeDosReplayFromFixedTicks(longSpan, source), /motion span exceeds 1049 ticks/);
});
