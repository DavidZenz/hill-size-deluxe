import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { distancePoints } from './finland-judging.mjs';
import { compareGateTiming } from './gate-timing.mjs';

const path = new URL('./fixtures/finland-k105-gate-dos.json.gz', import.meta.url);

test('the gate sampler reproduces exact starts, arming and timeouts from DOS Practice', () => {
  const { traces } = JSON.parse(gunzipSync(readFileSync(path)));
  const starts = {
    'both-then-right': [65, 94], 'early-tap': [66, 86], 'last-start': [1084, 1104],
    'left-held': [65, 92], 'menu-held': [100, 120], 'menu-two': [100, 120],
    neutral: [null, null], 'right-held': [null, null], 'too-late': [null, null],
  };
  assert.deepEqual(Object.keys(traces).sort(), Object.keys(starts).sort());
  for (const [name, { plan, fields, rows: samples }] of Object.entries(traces)) {
    const rows = samples.map(sample => Object.fromEntries(fields.map((field, i) => [field, sample[i]])));
    assert.equal(compareGateTiming(rows, plan), null, name);
    const started = rows.find(row => row.phase === 2)?.tick ?? null;
    const armed = rows.find(row => row.phase === 3)?.tick ?? null;
    assert.deepEqual([started, armed], starts[name], name);
    const timeout = rows.find(row => row.result_latch === 1);
    if (started === null) {
      assert.equal(timeout.tick, 1085, name);
      assert.equal(timeout.p4c55, -1, name);
      assert.equal(timeout.p5236, -129, name);
      for (let judge = 1; judge <= 5; judge++) assert.equal(timeout['judge_counts_' + judge], 0, name);
    } else {
      assert.equal(timeout, undefined, name);
    }
  }
});

test('distance points use the DOS K-point bands for timeouts and measured distances', () => {
  const { nativeScores } = JSON.parse(gunzipSync(readFileSync(path)));
  assert.deepEqual(nativeScores.map(row => row.hill_k), [105, 135, 170, 220]);
  for (const result of nativeScores) {
    assert.equal(result.tick, 1085);
    assert.equal(result.p4c55, -1);
    assert.equal(result.result_latch, 1);
    assert.equal(result.scoring_distance, 0);
    assert.equal(distancePoints(result.hill_k, result.scoring_distance), result.p5236);
  }
  for (const [k, halfMeterShort] of [[90, 59], [91, 59.1], [144, 59.1], [145, 119.4]]) {
    assert.equal(distancePoints(k, k - 0.5), Math.fround(halfMeterShort), `K${k}`);
  }
});
