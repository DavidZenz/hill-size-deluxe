import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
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
