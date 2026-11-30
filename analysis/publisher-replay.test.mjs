import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { decodeReplay } from './replay.mjs';
import { decodeMeasuredSlopes, verifyRecordedJump } from './verify-recorded-jump.mjs';

const archive = new URL('./fixtures/publisher-replay-dos.json.gz', import.meta.url);
const { fields, stockFields, cases } = JSON.parse(gunzipSync(readFileSync(archive)));
const sha256 = data => createHash('sha256').update(data).digest('hex');

for (const [hill, distance, contact, stop, midpointSamples] of [
  [135, '149.16', 768, 1246, 1230],
  [170, '193.08', 953, 1330, 1536],
  [220, '260.67', 1137, 1431, 1890],
]) {
  test(`publisher K${hill} replay matches the DOS trajectory and judging through full stop`, () => {
    const sample = cases.find(entry => entry.hill === hill);
    const bytes = Buffer.from(sample.replay, 'base64');
    const replay = decodeReplay(bytes);
    const rows = sample.frames.map(frame => Object.fromEntries(fields.map((field, i) => [field, frame[i]])));
    assert.equal(sha256(bytes), sample.result.replaySha256);
    assert.equal(replay.hillId, sample.hillId);
    assert.equal(replay.distanceText, distance);
    assert.equal(replay.motionEndTick, contact);
    assert.equal(rows.length, stop - 1);
    const landing = rows[contact - 2];
    assert.equal(landing.distance.toFixed(2), distance);
    assert.equal(landing.p4cb4, 0);
    assert.deepEqual(sample.captures.unmodifiedTicks, rows.map(row => row.tick));
    const unmodified = sample.captures.unmodifiedTicks.map(tick => stockFields.map(field => rows[tick - 2][field]));
    assert.equal(sha256(JSON.stringify(unmodified)), sample.captures.unmodifiedRowsSha256);

    const slopes = decodeMeasuredSlopes(sample.evidence);
    assert.equal(slopes.length, midpointSamples);
    const checked = verifyRecordedJump(bytes, { ...sample.evidence, slopes }, landing, rows);
    assert.deepEqual([checked.contact, checked.stop, checked.midpointSamples], [contact, stop, midpointSamples]);
    assert.deepEqual(checked.marks, sample.result.marks);
    assert.equal(checked.totalPoints, sample.result.totalPoints);
  });
}
