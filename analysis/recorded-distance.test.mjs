import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { measureLanding, surfaceSlope } from './finland-k105.mjs';
import { landingArcLength } from './hill-geometry.mjs';
import { measureRecordedLanding } from './recorded-distance.mjs';

const source = new URL('./fixtures/landing-distance-dos.json', import.meta.url);
const { cases } = JSON.parse(readFileSync(source));
assert.equal(Object.keys(cases).length, 11);

for (const [name, evidence] of Object.entries(cases)) {
  test(`${name} final landing interval and both distance stores match DOS`, () => {
    const { start, end, contactX, landingOffset, distance, scoringDistance } = evidence;
    assert.equal(evidence.captures, 2);
    assert.equal(evidence.total, evidence.nativeTotal);
    assert.ok(evidence.last.origin < end);
    assert.ok(end - evidence.last.origin <= Math.fround(0.1));
    assert.equal(Math.fround(contactX - landingOffset), end);
    const expected = { distance, scoringDistance };
    assert.deepEqual(measureRecordedLanding(evidence, start, end), expected);
    if (name.endsWith('-105')) {
      assert.deepEqual(measureLanding(contactX, landingOffset), expected);
      const digest = createHash('sha256');
      const sample = Buffer.alloc(8);
      const total = landingArcLength(start, end, midpoint => {
        const slope = surfaceSlope(midpoint);
        sample.writeFloatLE(midpoint, 0);
        sample.writeFloatLE(slope, 4);
        digest.update(sample);
        return slope;
      });
      assert.equal(total, evidence.nativeTotal);
      assert.equal(digest.digest('hex'), evidence.querySha256);
    }
  });
}

test('full measured integration recomputes the running total and checks sample coverage', () => {
  const start = 0;
  const end = 0.25;
  const fullSteps = Math.fround(0.2);
  const nativeTotal = Math.fround(fullSteps + Math.fround(end - fullSteps) * Math.sqrt(2));
  const evidence = { start, end, slopes: [0, 0, 1], nativeTotal, nativePrefix: 1000 };
  assert.deepEqual(measureRecordedLanding(evidence, start, end), {
    distance: Math.fround(0.27), scoringDistance: 0,
  });
  assert.throws(() => measureRecordedLanding({ ...evidence, slopes: [0, 0] }, start, end), /Missing measured slope/);
  assert.throws(() => measureRecordedLanding({ ...evidence, slopes: [0, 0, 0] }, start, end), /complete landing arc differs/);
  assert.throws(() => measureRecordedLanding({ ...evidence, slopes: [0, 0, 1, 0] }, start, end), /Unused measured landing slopes/);
});
