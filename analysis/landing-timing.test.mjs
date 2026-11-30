import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { compareLandingTiming } from './landing-timing.mjs';
import { decodeReplay, makeFinlandLandingTimingProbe } from './replay.mjs';

const fixture = new URL('./fixtures/finland-k105-landing-timing-dos.json.gz', import.meta.url);
const original = readFileSync(new URL('../EXAMPLE.RPL', import.meta.url));

function toRow(fields, sample) {
  return Object.fromEntries(fields.map((field, index) => [field, sample[index]]));
}

test('Finland landing schedules match DOS inputs, preparation, scoring and full rollout', () => {
  const cases = JSON.parse(gunzipSync(readFileSync(fixture)));
  assert.equal(Object.keys(cases).length, 26);
  for (const [name, trace] of Object.entries(cases)) {
    const { mode, left, right, replayHash } = trace.input;
    const rows = trace.rows.map(sample => toRow(trace.fields, sample));
    const bytes = mode === 'replay' ? makeFinlandLandingTimingProbe(original, left, right) : null;
    const replay = bytes && decodeReplay(bytes);
    if (bytes) assert.equal(createHash('sha256').update(bytes).digest('hex'), replayHash, name);
    for (const row of rows) {
      const takingOff = row.tick >= 336 && row.tick < 349;
      const input = replay?.inputAt(row.tick) ?? {
        left: Number(takingOff || row.tick === 65 || row.tick === left),
        right: Number(takingOff || row.tick === right), motionY: 0,
      };
      const motionY = row.tick <= trace.contact ? input.motionY : 0;
      assert.deepEqual([row.left, row.right, row.motion_y], [input.left, input.right, motionY], `${name}, tick ${row.tick}`);
    }
    const actual = compareLandingTiming(name, rows);
    assert.equal(actual.status, 'match', `${name}: ${JSON.stringify(actual.firstDifference)}`);
    assert.equal(actual.dos.contact.tick, trace.contact, name);
    assert.equal(actual.dos.contact.distance, trace.distance, name);
    assert.equal(actual.dosContactFlags.fallType, trace.fall, name);
    assert.deepEqual(actual.score.marks, trace.marks, name);
    assert.equal(actual.score.total, trace.points, name);
    assert.equal(actual.stopTick, trace.stop, name);
  }
});

test('DOS confirms the landing cap and mirrored live knee targets', () => {
  const cases = JSON.parse(gunzipSync(readFileSync(fixture)));
  const row = (name, tick) => {
    const trace = cases[name];
    return toRow(trace.fields, trace.rows[tick - 2]);
  };
  assert.equal(row('replay 620-0', 660).phase, 8);
  assert.equal(row('replay 620-0', 661).phase, 9);
  assert.equal(row('replay 620-0', 661).p4c8e, Math.fround(0.6));
  assert.equal(row('replay 620-660', 660).phase, 9);
  assert.equal(row('replay 620-660', 661).p4c8e, row('replay 620-0', 660).p4c8e);
  assert.equal(row('replay 620-662', 662).p4c8e, Math.fround(0.6));
  for (const name of ['replay 697-0', 'replay 0-697', 'replay 697-697']) {
    assert.equal(row(name, 696).p52aa, 5);
    const contact = row(name, 697);
    assert.equal(contact.p52aa, 6);
    assert.deepEqual([contact.p5334, contact.p5358], [0, 0]);
    assert.deepEqual([contact.p537c, contact.p53a0], [Math.fround(0.1), Math.fround(0.1)]);
    assert.equal(row(name, 698).p537c, 3);
  }
  const left = row('live 565-578', 578);
  const right = row('live 578-565', 578);
  assert.deepEqual([left.landing_side, right.landing_side], [2, 1]);
  assert.deepEqual([left.p5338, left.p535c], [right.p535c, right.p5338]);
  assert.equal(cases['live 565-578'].distance, cases['live 578-565'].distance);
  assert.deepEqual(cases['live 565-578'].marks, cases['live 578-565'].marks);
});
