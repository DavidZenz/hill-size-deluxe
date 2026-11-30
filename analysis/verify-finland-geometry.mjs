import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { landingHeight, measureLanding, surfaceAngle, surfaceHeight } from './finland-k105.mjs';

const path = process.argv[2] ?? new URL('./fixtures/finland-k105-example.csv', import.meta.url);
const [header, ...rows] = readFileSync(path, 'utf8').trim().split(/\r?\n/);
const columns = header.split(',');
const fields = ['phase', 'x', 'height', 'surface_angle', 'terrain_x', 'terrain_y'];
const indices = fields.map(field => {
  const i = columns.indexOf(field);
  assert.ok(i >= 0, `Missing capture column ${field}`);
  return i;
});

const terrainCoordinates = new Set();
let approachSamples = 0;
let landing;
let reported;
const offsetColumn = columns.indexOf('p4c8e');
const distanceColumn = columns.indexOf('distance');
const scoringColumn = columns.indexOf('scoring_distance');
const hasDistance = [offsetColumn, distanceColumn, scoringColumn].every(i => i >= 0);
for (const [index, row] of rows.entries()) {
  const cells = row.split(',');
  const [phase, x, height, angle, cacheX, cacheY] = indices.map(i => {
    const value = Number(cells[i]);
    assert.ok(cells[i]?.trim() && Number.isFinite(value), `Invalid ${columns[i]} on line ${index + 2}`);
    return value;
  });
  assert.equal(landingHeight(cacheX), cacheY, `Terrain cache at x=${cacheX} on line ${index + 2}`);
  terrainCoordinates.add(cacheX);
  if (phase >= 1 && phase <= 4) {
    assert.equal(surfaceHeight(x), height, `Inrun height at x=${x} on line ${index + 2}`);
    assert.equal(surfaceAngle(x), angle, `Inrun angle at x=${x} on line ${index + 2}`);
    approachSamples++;
  }
  if (hasDistance && (phase === 11 || phase === 12)) {
    landing ??= measureLanding(x, Number(cells[offsetColumn]));
    if (Number(cells[distanceColumn]) > 0) {
      reported ??= { distance: Number(cells[distanceColumn]), scoringDistance: Number(cells[scoringColumn]) };
    }
  }
}
assert.ok(terrainCoordinates.size > 1 && approachSamples > 0, 'Expected moving terrain and inrun samples');
console.log(`${terrainCoordinates.size} distinct terrain coordinates and ${approachSamples} inrun height/angle samples matched.`);
if (hasDistance) {
  assert.ok(reported, 'Expected a recorded result for this jump');
  assert.deepEqual(landing, reported, 'Measured and scoring distances at the first landed state');
  console.log(`Measured ${landing.distance} m and scoring distance ${landing.scoringDistance} m matched.`);
}
