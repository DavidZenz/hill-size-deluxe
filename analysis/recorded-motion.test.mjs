import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { compareRecordedMotion, recordedMotionFields } from './recorded-motion.mjs';

const archive = new URL('./fixtures/cross-hill-motion-dos.json.gz', import.meta.url);
const { fields, traces } = JSON.parse(gunzipSync(readFileSync(archive)));
assert.deepEqual(fields, recordedMotionFields);
assert.equal(traces.length, 6);

const loadSamples = ({ frames }) => frames.map(frame =>
  Object.fromEntries(fields.map((field, index) => [field, frame[index]])));

for (const [hill, cleanStop, fallStop] of [[135, 1302, 1466], [170, 1384, 1532], [220, 1439, 1561]]) {
  for (const [landing, stop] of [['clean', cleanStop], ['fall', fallStop]]) {
    test(`K${hill} ${landing} motion matches from the gate release through DOS stop`, () => {
      const trace = traces.find(item => item.hill === hill && item.landing === landing);
      const samples = loadSamples(trace);
      assert.equal(samples[0].tick, 65);
      assert.equal(trace.capture.length, 2);
      assert.equal(samples.length, stop - 65 + 1);
      assert.equal(samples.find(row => row.p5299 > 0).tick, trace.contact);
      const halted = samples.find(row => row.result_latch === 1 && !row.airborne && row.p525c <= 0.01);
      assert.equal(halted.tick, stop);
      const { counts, firstDifference } = compareRecordedMotion(samples);
      assert.equal(firstDifference, null, JSON.stringify(firstDifference));
      assert.deepEqual(counts, trace.counts);
      assert.equal(counts.release, counts.contact);
      assert.ok(landing === 'clean' ? counts.contact === 1 : counts.contact > 1);
    });
  }
}

test('the cross-hill comparison identifies the first changed velocity sample', () => {
  const samples = loadSamples(traces[0]);
  const changed = samples.find(row => row.airborne);
  changed.vx = Math.fround(changed.vx + 1);
  const { firstDifference } = compareRecordedMotion(samples);
  assert.equal(firstDifference.tick, changed.tick);
  assert.deepEqual(firstDifference.differences.map(({ field }) => field), ['vx']);
});
