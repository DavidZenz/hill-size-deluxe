import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { compareRecordedRollout } from './recorded-rollout.mjs';

const loadArchive = name => JSON.parse(gunzipSync(readFileSync(new URL(`./fixtures/${name}.json.gz`, import.meta.url))));
function loadRows(fields, trace) {
  assert.ok(trace.collisionEvidence.captures.length >= 2);
  assert.deepEqual(trace.collisionEvidence.singleObservationTicks, []);
  const rows = trace.frames.map(frame => Object.fromEntries(fields.map((field, index) => [field, frame[index]])));
  Object.assign(rows[0], trace.initial);
  return rows;
}

const { fields, cases } = loadArchive('cross-hill-fall-rollout-dos');
assert.equal(cases.length, 6);
assert.ok(fields.includes('collision_height'));

for (const [hill, name, contact, stop] of [
  [135, 'fall', 660, 1466], [170, 'fall', 737, 1532], [220, 'fall', 735, 1561],
  [135, 'early', 656, 1391], [170, 'early', 688, 1508], [220, 'early', 626, 1616],
]) {
  test(`K${hill} ${name} rollout carries its motion, joints and RNG through DOS stop`, () => {
    const trace = cases.find(entry => entry.hill === hill && entry.name === name);
    const rows = loadRows(fields, trace);
    assert.equal(rows[0].tick, contact);
    assert.equal(rows[0].p4cb4, 4);
    assert.equal(rows.length, stop - contact + 1);
    assert.ok(trace.captures.length >= 3);
    const halted = rows.find(row => row.result_latch === 1 && !row.airborne && row.p525c <= 0.01);
    assert.equal(halted.tick, stop);
    const { rebounds, firstDifference } = compareRecordedRollout(rows);
    assert.equal(firstDifference, null, JSON.stringify(firstDifference));
    assert.deepEqual(rebounds, trace.rebounds);
    assert.equal(rebounds.delayed.length, 3);
  });
}

test('the rollout predicts recontact from collision height when the expected airborne flag is wrong', () => {
  const trace = cases.find(entry => entry.hill === 135 && entry.name === 'fall');
  const rows = loadRows(fields, trace);
  const recontact = rows.find((row, index) => index > 0 && rows[index - 1].airborne && !row.airborne);
  recontact.airborne = 1;
  const { firstDifference } = compareRecordedRollout(rows);
  assert.equal(firstDifference.tick, recontact.tick);
  assert.deepEqual(firstDifference.differences.find(({ field }) => field === 'airborne'), {
    field: 'airborne', dos: 1, simulator: 0,
  });
});

const clean = loadArchive('cross-hill-clean-rollout-dos');
assert.ok(clean.fields.includes('collision_height'));
for (const [hill, contact, stand, brake, stop] of [
  [105, 693, 834, 870, 1131], [135, 657, 798, 917, 1302],
  [170, 733, 874, 1117, 1384], [220, 732, 873, 1225, 1439],
]) {
  test(`K${hill} clean rollout matches standing, braking and stop with the measured slopes`, () => {
    const trace = clean.traces.find(entry => entry.hill === hill);
    const rows = loadRows(clean.fields, trace);
    assert.equal(rows[0].tick, contact);
    assert.equal(rows[0].p4cb4, 0);
    assert.equal(rows.length, stop - contact + 1);
    assert.equal(trace.captures.filter(capture => capture.instrumented).length, 2);
    assert.equal(trace.captures.filter(capture => !capture.instrumented).length, 2);
    for (const { tick, slope, ahead, observations } of trace.slopes) {
      const row = rows[tick - contact];
      assert.equal(observations, 2);
      assert.equal(Math.fround(Math.atan(slope)), row.surface_angle);
      row.braking_slope = slope;
      row.braking_slope_ahead = ahead;
    }
    assert.equal(trace.slopes[0].tick, stand + 36);
    assert.equal(trace.slopes.at(-1).tick, brake);
    assert.equal(trace.slopes.length, brake - stand - 35);
    assert.equal(trace.slopes.filter(sample => sample.ahead !== null).length, 1);
    const halted = rows.find(row => row.result_latch === 1 && !row.airborne && row.p525c <= 0.01);
    assert.equal(halted.tick, stop);
    const { templateChanges, firstDifference } = compareRecordedRollout(rows);
    assert.equal(firstDifference, null, JSON.stringify(firstDifference));
    assert.deepEqual(templateChanges, [{ tick: stand, template: 7 }, { tick: brake, template: 8 }]);
  });
}
