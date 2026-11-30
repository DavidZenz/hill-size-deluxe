import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { startFinlandRollout } from './finland-rollout.mjs';
import { compareRecordedJump } from './recorded-jump.mjs';
import { compareRecordedRollout } from './recorded-rollout.mjs';

const loadArchive = name => JSON.parse(gunzipSync(readFileSync(new URL(`./fixtures/${name}.json.gz`, import.meta.url))));
const { fields, traces } = loadArchive('cross-hill-jump-dos');
assert.equal(traces.length, 9);
const cleanRollouts = loadArchive('cross-hill-clean-rollout-dos');
const fallRollouts = loadArchive('cross-hill-fall-rollout-dos');
const { cases: distances, replayChecks } = JSON.parse(readFileSync(new URL('./fixtures/landing-distance-dos.json', import.meta.url)));

const toRows = (fields, frames) => frames.map(frame =>
  Object.fromEntries(fields.map((field, index) => [field, frame[index]])));

for (const [hill, name, release, contact] of [
  [135, 'clean', 338, 657], [135, 'fall', 338, 660], [135, 'early', 337, 656],
  [170, 'clean', 405, 733], [170, 'fall', 405, 737], [170, 'early', 403, 688],
  [220, 'clean', 403, 732], [220, 'fall', 403, 735], [220, 'early', 401, 626],
]) {
  test(`K${hill} ${name} replay generates the DOS jump and judges with measured terrain`, () => {
    const trace = traces.find(item => item.hill === hill && item.name === name);
    const rows = toRows(fields, trace.frames);
    const bytes = Buffer.from(trace.replay, 'base64');
    assert.equal(createHash('sha256').update(bytes).digest('hex'), trace.replaySha256);
    assert.equal(rows[0].tick, 2);
    assert.equal(rows[0].phase, 1);
    assert.equal(rows.length, contact - 1);
    assert.equal(trace.originalCoverage, rows.length);
    assert.equal(rows.at(-1).p4cb4, name === 'clean' ? 0 : 4);
    if (name === 'early') {
      const correction = rows[release - 3];
      assert.equal(correction.tick, release - 1);
      assert.equal(correction.phase, 5);
      assert.equal(correction.release_pending, 1);
      assert.equal(correction.early_takeoff_slope, trace.earlyCorrection.slope);
      assert.equal(correction.p4c67, trace.earlyCorrection.takeoffTime);
    }
    const result = compareRecordedJump(bytes, rows, distances[`${name}-${hill}`]);
    assert.equal(result.firstDifference, null, JSON.stringify(result.firstDifference));
    assert.equal(result.release, release);
    assert.equal(result.contact, contact);
    assert.equal(result.score.total, rows.at(-1).p5236);
  });
}

for (const trace of traces) {
  const { hill, name } = trace;
  test(`K${hill} ${name} replay carries the calculated touchdown state through full stop`, () => {
    const { jump, score, firstDifference } = compareRecordedJump(
      Buffer.from(trace.replay, 'base64'), toRows(fields, trace.frames), distances[`${name}-${hill}`],
    );
    assert.equal(firstDifference, null, JSON.stringify(firstDifference));
    const archive = name === 'clean' ? cleanRollouts : fallRollouts;
    const recorded = (archive.traces ?? archive.cases).find(item => item.hill === hill
      && (name === 'clean' || item.name === name));
    const rows = toRows(archive.fields, recorded.frames);
    for (const { tick, slope, ahead } of recorded.slopes ?? []) {
      const row = rows[tick - recorded.contact];
      row.braking_slope = slope;
      row.braking_slope_ahead = ahead;
    }
    const result = compareRecordedRollout(rows, startFinlandRollout(jump, score.postResultSeed));
    assert.equal(result.firstDifference, null, JSON.stringify(result.firstDifference));
    assert.equal(rows.at(-1).tick, recorded.stop);
    const fullDistanceReplay = replayChecks[`${name}-${hill}`];
    assert.equal(fullDistanceReplay.replaySha256, trace.replaySha256);
    assert.equal(fullDistanceReplay.midpointSamples, distances[`${name}-${hill}`].samples);
    assert.equal(fullDistanceReplay.contact, jump.tick);
    assert.equal(fullDistanceReplay.stop, recorded.stop);
    assert.equal(fullDistanceReplay.ticks, trace.frames.length + rows.length - 1);
    assert.deepEqual(fullDistanceReplay.marks, score.marks);
    assert.equal(fullDistanceReplay.totalPoints, score.total);
  });
}

test('the replay calculation detects a changed reported landing distance', () => {
  const trace = traces.find(item => item.hill === 135 && item.name === 'clean');
  const rows = toRows(fields, trace.frames);
  const contact = rows.at(-1);
  const expected = contact.distance;
  contact.distance = Math.fround(expected + 1);
  const { firstDifference } = compareRecordedJump(Buffer.from(trace.replay, 'base64'), rows, distances['clean-135']);
  assert.equal(firstDifference.tick, contact.tick);
  assert.deepEqual(firstDifference.differences, [{ field: 'distance', dos: contact.distance, simulator: expected }]);
});
