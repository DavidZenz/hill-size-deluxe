import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { comparePracticeRollout } from './finland-live-compare.mjs';
import { decodeReplay } from './replay.mjs';
import { decodeMeasuredSlopes, verifyRecordedJump } from './verify-recorded-jump.mjs';

const fixture = new URL('./fixtures/finland-k105-early-scoring-sweep-dos.json.gz', import.meta.url);
const { fields, cases } = JSON.parse(gunzipSync(readFileSync(fixture)));

for (const [hold, firstScoredStart] of [[8, 309], [9, 306], [10, 305]]) {
  test(`Finland ${hold}-tick hold matches DOS across the early-scoring boundary`, () => {
    const sweep = cases.filter(item => item.hold === hold);
    assert.deepEqual(sweep.map(item => item.start), [304, 305, 306, 307, 308, 309, 310]);
    for (const item of sweep) {
      const { start, offline, distanceEvidence } = item;
      const name = `${start}-${hold}`;
      const bytes = Buffer.from(item.replay, 'base64');
      assert.equal(createHash('sha256').update(bytes).digest('hex'), item.replaySha256, name);
      const replay = decodeReplay(bytes);
      assert.equal(replay.startTick, 65, name);
      assert.equal(replay.takeoffTick, start, name);
      assert.equal(replay.landingRightTick, start + 15, name);

      const rows = item.frames.map(frame => Object.fromEntries(fields.map((key, index) => [key, frame[index]])));
      assert.equal(rows.length, offline.stop - 1, name);
      assert.equal(rows.length, offline.ticks, name);
      assert.ok(offline.captureSamples.length >= 2, name);
      const inputs = rows.filter(row => row.left || row.right || row.motion_y)
        .map(({ tick, left, right, motion_y }) => [tick, left, right, motion_y]);
      assert.deepEqual(inputs, [
        [65, 1, 0, 0],
        ...Array.from({ length: hold }, (_, index) => [start + index, 1, 1, 0]),
        [start + 15, 0, 1, 0],
      ], name);

      const contact = rows[offline.contact - 2];
      const scored = start >= firstScoredStart;
      assert.equal(contact.tick, offline.contact, name);
      assert.equal(contact.x > contact.p457e, scored, name);
      assert.equal(contact.distance > 0 && contact.scoring_distance > 0, scored, name);
      assert.equal(contact.distance, distanceEvidence.distance, name);
      assert.equal(contact.scoring_distance, distanceEvidence.scoringDistance, name);
      assert.equal(contact.p5236, offline.totalPoints, name);

      const slopes = decodeMeasuredSlopes(distanceEvidence);
      assert.equal(slopes.length, offline.midpointSamples, name);
      assert.equal(slopes.length > 0, scored, name);
      const measured = verifyRecordedJump(bytes, { ...distanceEvidence, slopes }, contact, rows);
      assert.deepEqual(measured.marks, offline.marks, name);
      assert.equal(measured.totalPoints, offline.totalPoints, name);
      assert.equal(measured.stop, offline.stop, name);

      const modeled = comparePracticeRollout(name, rows);
      assert.equal(modeled.status, 'match', JSON.stringify(modeled.firstDifference));
      assert.equal(modeled.stopTick, offline.stop, name);
      assert.equal(modeled.rolloutTicks, offline.stop - offline.contact + 1, name);
    }
  });
}
