import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { checkLiveRightTiming } from './takeoff-sweep-live.mjs';

const fixture = new URL('./fixtures/finland-k105-live-right-sweep-dos.json.gz', import.meta.url);

test('all live three-tick right-first schedules match Finland through full stop', () => {
  const { columns, traces } = JSON.parse(gunzipSync(readFileSync(fixture)));
  assert.equal(Object.keys(traces).length, 32);
  for (let lead = 322; lead <= 353; lead++) {
    const trace = traces[lead];
    const rows = trace.samples.map(sample => Object.fromEntries(columns.map((column, i) => [column, sample[i]])));
    const result = checkLiveRightTiming(lead, rows);
    assert.equal(result.status, 'match', `tick ${lead}: ${JSON.stringify(result.firstDifference)}`);
    assert.equal(rows.length, trace.stop - 1);
    assert.equal(result.dos.contact.tick, trace.contact);
    assert.equal(result.dos.contact.distance, trace.distance);
    assert.equal(result.dosContactFlags.fallType, trace.fall);
    assert.equal(result.stopTick, trace.stop);
    assert.deepEqual(result.score.marks, trace.marks);
    assert.equal(result.score.total, trace.points);
  }
});
