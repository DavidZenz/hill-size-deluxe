import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { comparePracticeRollout } from './finland-live-compare.mjs';
import { createFixedTickInput, tickHz } from './fixed-tick-input.mjs';
import { encodeDosPracticeReplay } from './practice-replay.mjs';
import { decodeReplay } from './replay.mjs';
import { simulateReplayRollout, simulateScoredContact } from './takeoff-sweep-rollout.mjs';
import { decodeMeasuredSlopes, verifyRecordedJump } from './verify-recorded-jump.mjs';

const fixture = new URL('./fixtures/finland-k105-close-scoring-dos.json.gz', import.meta.url);
const cases = JSON.parse(gunzipSync(readFileSync(fixture)));
const sha256 = input => createHash('sha256').update(input).digest('hex');
const sampledStyle = row => ({ cost: row.p4c5a, airSeconds: row.p4c5f, prepSeconds: row.p4c63 });

for (const [hold, contactTick, stopTick, distance, scoringDistance, points, slopeCount] of [
  [8, 346, 1273, 0, 0, -129, 0],
  [9, 382, 1293, 8.05, 8, -102.5, 80],
  [10, 384, 1293, 8.64, 8.5, -101.6, 85],
]) {
  test(`Finland ${hold}-tick takeoff hold matches DOS scoring and rollout style registers`, () => {
    const item = cases.find(entry => entry.hold === hold);
    const bytes = Buffer.from(item.replay, 'base64');
    assert.equal(sha256(bytes), item.replaySha256);
    const rows = item.frames.map(row => Object.fromEntries(item.fields.map((field, index) => [field, row[index]])));
    const nativeContact = rows[contactTick - 2];
    assert.equal(rows.length, stopTick - 1);
    assert.equal(nativeContact.tick, contactTick);
    assert.equal(nativeContact.x <= nativeContact.p457e, hold === 8);
    assert.equal(nativeContact.distance, Math.fround(distance));
    assert.equal(nativeContact.scoring_distance, scoringDistance);
    assert.equal(nativeContact.p5236, Math.fround(points));
    const slopes = decodeMeasuredSlopes(item.distanceEvidence);
    assert.equal(slopes.length, slopeCount);
    assert.equal(verifyRecordedJump(bytes, { ...item.distanceEvidence, slopes }, nativeContact, rows).stop, stopTick);

    const { contact, flight, score } = simulateScoredContact(bytes);
    assert.equal(contact.tick, contactTick);
    assert.equal(score.flightDeduction, hold === 8 ? flight.cost : Math.fround(0.35));
    assert.deepEqual(score.marks, hold === 8 ? [20, 20, 20, 20, 20] : [5, 5, 4, 3, 3]);
    assert.equal(score.counted.reduce((a, b) => a + b), hold === 8 ? 0 : 3);
    const rollout = [...simulateReplayRollout(bytes)];
    const expected = rows.slice(contactTick - 2);
    assert.equal(rollout.length, expected.length);
    const fixedFields = item.fields.filter(field => field === 'p5236' || field.startsWith('judge_'));
    for (const [index, state] of rollout.entries()) {
      const row = expected[index];
      assert.equal(state.tick, row.tick);
      assert.deepEqual(state.flightStyle, sampledStyle(row), `style at tick ${row.tick}`);
      for (const field of fixedFields) assert.equal(row[field], nativeContact[field], `${field} at tick ${row.tick}`);
    }
    assert.ok(rollout.at(-1).flightStyle.cost > score.flightDeduction);

    if (item.browser) {
      const { scenario, browser, playbackTicks, trialCount } = item.browser;
      const input = createFixedTickInput(0);
      let held = 0;
      for (const { tick, buttons } of scenario.controls) {
        for (const bit of [1, 2]) {
          if ((held ^ buttons) & bit) input.recordButton((tick - 1.5) * 1000 / tickHz, bit, Boolean(buttons & bit));
        }
        held = buttons;
      }
      input.advanceTo((stopTick - 1) * 1000 / tickHz);
      const recording = input.exportReplay();
      const exported = encodeDosPracticeReplay(recording, scenario.initial);
      assert.equal(decodeReplay(exported).motionEndTick, contactTick);
      assert.equal(trialCount, 2);
      assert.equal(playbackTicks, rows.length);
      assert.equal(browser.recordingSha256, sha256(recording));
      assert.equal(browser.replaySha256, sha256(exported));
      assert.equal(browser.rolloutStyleSha256,
        sha256(JSON.stringify(expected.map(row => [row.tick, row.p4c5a, row.p4c5f, row.p4c63]))));
    }
  });
}

test('rollout comparison reports the first changed post-contact style counter', () => {
  const { fields, frames, offline } = cases.find(item => item.hold === 9);
  const rows = frames.map(row => Object.fromEntries(fields.map((field, index) => [field, row[index]])));
  const changed = rows[offline.stop - 3];
  const cost = changed.p4c5a;
  changed.p4c5a = 0;
  const result = comparePracticeRollout('damaged style sample', rows);
  assert.equal(result.status, 'diverged');
  assert.equal(result.stage, 'rollout');
  assert.deepEqual(result.firstDifference, { tick: changed.tick, fields: [{ field: 'p4c5a', dos: 0, simulator: cost }] });
});
