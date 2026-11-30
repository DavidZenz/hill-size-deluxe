import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { stepAirborne } from './airborne.mjs';
import { createFixedTickInput, tickHz } from './fixed-tick-input.mjs';
import { decodeReplay, encodeDosReplayFromFixedTicks } from './replay.mjs';
import { decodeMeasuredSlopes, verifyRecordedJump } from './verify-recorded-jump.mjs';

const archive = new URL('./fixtures/registered-hill-replays-dos.json.gz', import.meta.url);
const { fields, cases } = JSON.parse(gunzipSync(readFileSync(archive)));
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

test('registered DOS references include a clean landing and a fall on every additional hill', () => {
  const expected = Array.from({ length: 28 }, (_, index) => index + 5);
  for (const isFall of [false, true]) {
    const ids = [...new Set(cases.filter(sample => Boolean(sample.fall) === isFall).map(sample => sample.hillId))]
      .sort((a, b) => a - b);
    assert.deepEqual(ids, expected);
  }
});

test('lift cap entry and exit match the registered DOS jumps', () => {
  const storedWeight = 588.5999755859375;
  const liftIndex = fields.indexOf('f5280');
  const unpack = frame => Object.fromEntries(fields.map((field, index) => [field, frame[index]]));
  const capped = [];
  let adjacent = 0;
  for (const { name, frames } of cases) {
    const cappedSteps = frames.flatMap((sample, index) => sample[liftIndex] === storedWeight ? [index] : []);
    if (!cappedSteps.length) continue;
    const nearCap = new Set(cappedSteps.flatMap(index => [index - 1, index, index + 1]));
    for (const index of nearCap) {
      const before = unpack(frames[index - 1]);
      const after = unpack(frames[index]);
      assert.equal(after.tick, before.tick + 1, name);
      assert.deepEqual([before.airborne, after.airborne], [1, 1], name);
      const state = stepAirborne({
        x: before.x, height: before.height, velocityX: before.vx, velocityDown: before.vy_down,
        timeStep: before.dt, mass: before.mass, pose: before.pose, bodyScale: before.body_scale,
        firstSurfaceAngle: before.angle1, secondSurfaceAngle: before.angle2,
        windSpeed: after.wind_magnitude, windAngle: after.wind_angle,
      });
      assert.deepEqual([state.x, state.height, state.velocityX, state.velocityDown, state.bodyForce,
        state.firstForce, state.secondForce, state.upwardForce, state.dragForce],
      [after.x, after.height, after.vx, after.vy_down, after.f5274, after.f5278, after.f527c, after.f5280, after.f5284],
      `${name}, DOS tick ${after.tick}`);
      if (after.f5280 === storedWeight) {
        assert.equal(after.vy_down, before.vy_down, `${name}, capped DOS tick ${after.tick}`);
      } else {
        adjacent++;
      }
    }
    capped.push([name, cappedSteps.length]);
  }
  assert.deepEqual(capped, [
    ['bel-126m', 2], ['ger-135m', 1], ['300_82m', 10], ['hun-226m', 1], ['ita-256m', 1], ['rus-228m', 2],
  ]);
  assert.equal(adjacent, 12);
});

for (const sample of cases) {
  test(`registered DOS K${sample.hillK} ${sample.name} matches through full stop`, () => {
    const bytes = Buffer.from(sample.replay, 'base64');
    assert.equal(sha256(bytes), sample.result.replaySha256);
    const { inputAt, ...initial } = decodeReplay(bytes);
    assert.equal(initial.hillId, sample.hillId);
    const rows = sample.frames.map(frame => Object.fromEntries(fields.map((field, index) => [field, frame[index]])));
    const landing = rows[sample.result.contact - 2];
    assert.equal(landing.hill_k, sample.hillK);
    assert.equal(landing.distance, sample.distance);
    assert.equal(landing.p4cb4, sample.fall);
    assert.equal(rows.length, sample.result.stop - 1);
    const slopes = decodeMeasuredSlopes(sample.evidence);
    const result = verifyRecordedJump(bytes, { ...sample.evidence, slopes }, landing, rows);
    for (const field of ['hill', 'contact', 'stop', 'ticks', 'midpointSamples', 'marks', 'totalPoints']) {
      assert.deepEqual(result[field], sample.result[field], field);
    }

    const input = createFixedTickInput(0);
    let held = 0;
    for (const { tick, left, right, motion_y: motionY } of rows) {
      const time = (tick - 1.5) * 1000 / tickHz;
      const buttons = left | (right << 1);
      for (const bit of [1, 2]) {
        if ((held ^ buttons) & bit) input.recordButton(time, bit, Boolean(buttons & bit));
      }
      if (motionY) input.recordMove(time, 0, motionY);
      held = buttons;
    }
    input.advanceTo(rows.length * 1000 / tickHz);
    const encoded = decodeReplay(encodeDosReplayFromFixedTicks(input.exportReplay(), {
      ...initial, distanceText: sample.distance.toFixed(2),
    }));
    for (const { tick, left, right, motion_y: motionY } of rows) {
      const observed = { left, right, motionY };
      assert.deepEqual(inputAt(tick), observed, `DOS input at tick ${tick}`);
      assert.deepEqual(encoded.inputAt(tick), observed, `Exported input at tick ${tick}`);
    }

    if (sample.unmodified) {
      const { ticks, columns, valuesSha256 } = sample.unmodified;
      const values = ticks.map(tick => columns.map(field => rows[tick - 2][field]));
      assert.equal(sha256(JSON.stringify(values)), valuesSha256);
    }
  });
}
