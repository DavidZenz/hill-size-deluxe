import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { comparePracticeRollout } from './finland-live-compare.mjs';
import { compareLive } from './takeoff-sweep-compare.mjs';

const path = new URL('./fixtures/finland-k105-live-stagger-dos.json.gz', import.meta.url);
const { left, right } = JSON.parse(gunzipSync(readFileSync(path)));
const rolloutFixture = new URL('./fixtures/finland-k105-live-rollout-dos.json.gz', import.meta.url);
const { fields, rows: rolloutRows, alternateRight } = JSON.parse(gunzipSync(readFileSync(rolloutFixture)));
const unpack = row => Object.fromEntries(fields.map((field, index) => [field, row[index]]));
const rollouts = [0, 1].map(side => rolloutRows.map(pair => unpack(pair[side])));

test('live Practice observes both button orders at identical guest ticks', () => {
  assert.equal(left.length, 562);
  assert.equal(right.length, left.length);
  for (let index = 0; index < left.length; index++) {
    const { left: leadLeft, right: leadRight, ...leftState } = left[index];
    const { left: otherLeft, right: otherRight, ...rightState } = right[index];
    const tick = index + 2;
    assert.equal(leftState.tick, tick);
    assert.deepEqual(leftState, rightState, 'DOS state at tick ' + tick);
    if (tick >= 336 && tick <= 338) {
      assert.deepEqual([leadLeft, leadRight, otherLeft, otherRight], [1, 0, 0, 1]);
    } else {
      assert.deepEqual([leadLeft, leadRight], [otherLeft, otherRight]);
    }
  }
  for (const rows of [left, right]) {
    const firstBoth = rows.find(row => row.left && row.right);
    assert.equal(firstBoth.tick, 339);
  }
});

test('the existing simulator matches both captured Practice traces through first contact', () => {
  for (const [name, rows] of [['left-first', left], ['right-first', right]]) {
    const result = compareLive(name, rows);
    assert.equal(result.status, 'match', name);
    assert.equal(result.comparedTicks, 562, name);
    assert.equal(result.dos.release.tick, 350, name);
    assert.equal(result.dos.contact.tick, 563, name);
    assert.equal(result.dos.contact.distance.toFixed(2), '63.78', name);
    assert.equal(result.dosContactFlags.fallType, 4, name);
  }
});

test('scheduled three-tick right leads match DOS Practice through first contact', () => {
  const fixture = new URL('./fixtures/finland-k105-live-right-timing-dos.json.gz', import.meta.url);
  const { columns, traces } = JSON.parse(gunzipSync(readFileSync(fixture)));
  const leadTicks = Object.values(traces).map(trace => trace.leadTick);
  assert.ok(leadTicks.includes(323) && leadTicks.includes(353));
  for (const [name, { leadTick, dos }] of Object.entries(traces)) {
    const rows = dos.map(row => Object.fromEntries(columns.map((field, index) => [field, row[index]])));
    for (let offset = 0; offset < 13; offset++) {
      const sample = rows[leadTick - 2 + offset];
      assert.equal(sample.tick, leadTick + offset, name);
      assert.deepEqual([sample.left, sample.right], [Number(offset >= 3), 1], name);
    }
    const released = rows[leadTick - 2 + 13];
    assert.deepEqual([released.left, released.right], [0, 0], name);
    const result = compareLive(name, rows);
    assert.equal(result.status, 'match', JSON.stringify(result.firstDifference));
    assert.equal(result.comparedTicks, result.dos.contact.tick - 1, name);
  }
});

test('live comparison rejects a gap in qualified guest ticks', () => {
  assert.throws(() => compareLive('gapped-practice', right.filter(row => row.tick !== 337)),
    /Expected consecutive Finland K105 live samples/);
});

test('both live Practice button orders match through scoring and rollout stop', () => {
  const [leftRollout, rightRollout] = rollouts;
  for (const [index, first] of leftRollout.entries()) {
    const second = rightRollout[index];
    const staggered = first.tick >= 337 && first.tick <= 339;
    assert.deepEqual([first.left, first.right, second.left, second.right], staggered
      ? [1, 0, 0, 1]
      : [first.left, first.right, first.left, first.right]);
  }
  for (const [name, rows] of [['left-first', leftRollout], ['right-first', rightRollout]]) {
    const result = comparePracticeRollout(name, rows);
    assert.equal(result.status, 'match', JSON.stringify(result.firstDifference));
    assert.equal(result.comparedTicks, 569, name);
    assert.equal(result.dos.release.tick, 351);
    assert.equal(result.dos.contact.tick, 570);
    assert.equal(result.dos.contact.distance.toFixed(2), '65.51');
    assert.equal(result.dosContactFlags.fallType, 4);
    assert.deepEqual(result.score.marks, [3.5, 5.5, 6, 6, 1.5]);
    assert.equal(result.score.total, Math.fround(3.8));
    assert.equal(result.stopTick, 1182);
    assert.equal(result.rolloutTicks, 613);
  }
});

test('a second live wind and RNG seed match through scoring and rollout stop', () => {
  const rows = alternateRight.map(unpack);
  assert.notEqual(rows[0].rng, rollouts[0][0].rng);
  const result = comparePracticeRollout('right-first alternate wind', rows);
  assert.equal(result.status, 'match', JSON.stringify(result.firstDifference));
  assert.equal(result.dos.contact.tick, 574);
  assert.equal(result.dos.contact.distance.toFixed(2), '66.51');
  assert.equal(result.dosContactFlags.fallType, 4);
  assert.deepEqual(result.score.marks, [3.5, 4, 4, 5.5, 3.5]);
  assert.equal(result.score.total, Math.fround(2.1));
  assert.equal(result.stopTick, 1191);
  assert.equal(result.rolloutTicks, 618);
});

test('live rollout comparison reports the first divergent tick and rejects polling gaps', () => {
  const tick = 584;
  const [rows] = rollouts;
  const altered = rows.map(row => row.tick === tick ? { ...row, p4c84: -60 } : row);
  const result = comparePracticeRollout('altered', altered);
  assert.equal(result.status, 'diverged');
  assert.equal(result.stage, 'rollout');
  assert.deepEqual(result.firstDifference, { tick, fields: [{ field: 'p4c84', dos: -60, simulator: 0 }] });
  assert.throws(() => comparePracticeRollout('gapped', rows.filter(row => row.tick !== tick)),
    /Expected consecutive Finland K105 live samples at tick 584/);
});
