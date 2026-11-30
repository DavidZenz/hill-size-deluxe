const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');

// Read the transient stack buffer. Serialize the summary separately from the samples.
async function collectDistanceEvidence(guest, ds, contact) {
  const { reportedLandingDistance } = await import('./hill-geometry.mjs');
  const { integrateMeasuredSlopes } = await import('./recorded-distance.mjs');
  guest._dumpMemory(0);
  const { memBase } = guest.memoryContents;
  const memory = new DataView(guest.HEAPU8.buffer);
  const cursor = memory.getUint16(memBase + ds + 0x60a8, true);
  const start = contact.p457e;
  const digest = createHash('sha256');
  if (contact.x <= start) {
    // EXE 0x1ab26 writes zero distances without calling the arc integrator.
    assert.equal(cursor, 0, 'Unexpected distance samples for contact on the inrun');
    assert.equal(contact.distance, 0);
    assert.equal(contact.scoring_distance, 0);
    return { tick: contact.tick, start, end: start, total: 0, nativeTotal: 0, nativePrefix: 0,
      distance: 0, scoringDistance: 0, samples: 0, querySha256: digest.digest('hex'), slopes: [] };
  }
  assert.ok(cursor > 0 && cursor < 0x4000 && cursor % 4 === 0, 'Invalid DOS distance sample count');
  const nativeTotal = memory.getFloat32(memBase + ds + 0x60ac, true);
  const nativePrefix = memory.getFloat32(memBase + ds + 0x60b0, true);
  const slopeAddress = memBase + ds + 0x61a0;
  const end = Math.fround(contact.x - contact.p4c8e);
  const slopes = Array.from({ length: cursor / 4 }, (_, index) => memory.getFloat32(slopeAddress + 4 * index, true));
  let last;
  const query = Buffer.alloc(8);
  const total = integrateMeasuredSlopes(start, end, slopes, (midpoint, origin, slope) => {
    query.writeFloatLE(midpoint, 0);
    query.writeFloatLE(slope, 4);
    digest.update(query);
    last = { origin, midpoint, slope };
  });
  assert.equal(total, nativeTotal, 'Unrounded landing arc length');
  const result = reportedLandingDistance(total);
  assert.deepEqual(result, { distance: contact.distance, scoringDistance: contact.scoring_distance });
  return {
    tick: contact.tick, start, end, total, nativeTotal, nativePrefix, last, ...result, samples: slopes.length,
    querySha256: digest.digest('hex'), slopes,
  };
}

module.exports = { collectDistanceEvidence };
