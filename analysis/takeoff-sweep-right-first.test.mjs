import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { playFinlandReplay } from './finland-jump.mjs';
import { advanceFinlandFlightStyle, evaluateFinlandJudging } from './finland-judging.mjs';
import { rolloutFields } from './finland-live-compare.mjs';
import { makeRightFirstTakeoffProbe } from './replay.mjs';
import { compareReplay } from './takeoff-sweep-compare.mjs';
import { rolloutDigest, simulateReplayRollout } from './takeoff-sweep-rollout.mjs';

const fixture = new URL('./fixtures/finland-k105-right-first-dos.json.gz', import.meta.url);
const original = readFileSync(new URL('../EXAMPLE.RPL', import.meta.url));

test('each one-tick right-first Finland jump matches DOS from the gate through full stop', () => {
  const { approachColumns, rolloutColumns, traces } = JSON.parse(gunzipSync(readFileSync(fixture)));
  assert.equal(Object.keys(traces).length, 32);
  for (let lead = 322; lead <= 353; lead++) {
    const name = lead + '-right';
    const expected = traces[name];
    const bytes = makeRightFirstTakeoffProbe(original, lead);
    const samples = expected.approach.map(row => Object.fromEntries(approachColumns.map((key, i) => [key, row[i]])));
    assert.deepEqual([samples[lead - 2].left, samples[lead - 2].right], [0, 1], name);
    assert.deepEqual([samples[lead - 1].left, samples[lead - 1].right], [1, 1], name);
    const comparison = compareReplay(name, bytes, samples, true);
    assert.equal(comparison.replaySha256, expected.replaySha256, name);
    assert.equal(comparison.status, 'match', JSON.stringify(comparison.firstDifference ?? comparison.inputDifference));
    assert.equal(comparison.comparedTicks, expected.contact - 1, name);

    const rollout = [...simulateReplayRollout(bytes)].map(rolloutFields);
    assert.deepEqual(Object.keys(rollout[0]), rolloutColumns, name);
    assert.equal(rollout[0].tick, expected.contact, name);
    assert.equal(rollout.at(-1).tick, expected.stop, name);
    assert.equal(rollout.length, expected.stop - expected.contact + 1, name);
    assert.equal(rolloutDigest(rolloutColumns, rollout), expected.rolloutSha256, name);

    let contact;
    let style = { cost: 0, airSeconds: 0, prepSeconds: 0 };
    for (const jump of playFinlandReplay(bytes)) {
      style = advanceFinlandFlightStyle(style, contact, jump.motion);
      contact = jump;
    }
    const { marks, total, counted, revealTicks, lowJudge, highJudge } = evaluateFinlandJudging(contact, style);
    assert.deepEqual({ marks, total, counted, revealTicks, lowJudge, highJudge }, expected.score, name);
  }
});
