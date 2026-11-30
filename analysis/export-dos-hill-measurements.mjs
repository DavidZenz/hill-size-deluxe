import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { integrateMeasuredSlopes } from './recorded-distance.mjs';
import { decodeMeasuredSlopes } from './verify-recorded-jump.mjs';

function readFixture(name) {
  const bytes = readFileSync(new URL(`./fixtures/${name}`, import.meta.url));
  return JSON.parse(name.endsWith('.gz') ? gunzipSync(bytes) : bytes);
}

const index = readFileSync(new URL('./dsj21-roster.md', import.meta.url), 'utf8');
const roster = [...index.matchAll(/^\| (\d+) \| ([^|]+) \| K(\d+) \|/gm)]
  .map(([, id, name, kPoint]) => ({ id: Number(id), name, kPoint: Number(kPoint) }));
assert.equal(roster.length, 32);

const inrunFile = 'dos-inrun-boundaries.json';
const outrunFile = 'dos-outrun-boundaries.json';
const interiorFile = 'dos-outrun-interior.json';
const inrun = readFixture(inrunFile);
const outrun = readFixture(outrunFile);
const interior = readFixture(interiorFile);
const initial = readFixture('hill-initializer-evidence.json');
assert.equal(inrun.executableSha256, initial.executableSha256);
assert.equal(outrun.executableSha256, initial.executableSha256);
assert.equal(interior.executableSha256, initial.executableSha256);
assert.deepEqual(roster.map(hill => [hill.id, hill.kPoint]), initial.cases.map(hill => [hill.hillId, hill.hillK]));
for (const fixture of [inrun, outrun]) {
  assert.deepEqual(fixture.cases.map(hill => [hill.hillK, hill.replaySha256]),
    initial.cases.map(hill => [hill.hillK, hill.replaySha256]));
}

const byKPoint = new Map();
for (const [i, hill] of roster.entries()) {
  hill.inrun = inrun.cases[i].capture;
  hill.outrun = outrun.cases[i].captures[0];
  hill.lipX = hill.inrun.boundaries.find(boundary => boundary.name === 'takeoff-lip').samples[1].x;
  hill.outrunX = hill.outrun.samples[1].x;
  hill.landingHeights = new Map();
  hill.outrunHeights = new Map();
  byKPoint.set(hill.kPoint, hill);
}
for (const { hillK, replaySha256, captures } of interior.cases) {
  const hill = byKPoint.get(hillK);
  assert.equal(replaySha256, outrun.cases.find(item => item.hillK === hillK).replaySha256);
  assert.deepEqual(captures[0].samples, captures[1].samples);
  assert.deepEqual(captures[0].samples.map(sample => sample.x), [5, 15].map(offset => Math.fround(hill.outrunX + offset)));
  hill.outrunInterior = captures[0];
}

function collectHeights(file, archiveKPoint) {
  const archive = readFixture(file);
  const columns = ['tick', 'phase', 'x', 'collision_height', 'height', 'airborne', 'surface_angle']
    .map(name => archive.fields.indexOf(name));
  assert.ok(columns.every(index => index >= 0), file);
  for (const trace of archive.cases ?? archive.traces) {
    const kPoint = trace.hillK ?? trace.hill ?? archiveKPoint;
    const hill = byKPoint.get(kPoint);
    assert.ok(hill, `Unknown hill in ${file}`);
    const sourceCase = trace.name ?? (trace.start === undefined ? 'clean' : `start-${trace.start}-hold-${trace.hold}`);
    const evidence = trace.evidence;
    if (typeof evidence?.midpointSlopes === 'string' && evidence.samples > 0
      && (!hill.slopeRun || evidence.end > hill.slopeRun.evidence.end)) {
      hill.slopeRun = { file, sourceCase, evidence };
    }
    for (const frame of trace.frames) {
      const [tick, phase, x, height, skierHeight, airborne, surfaceAngle] = columns.map(index => frame[index]);
      if (!Number.isFinite(x) || !Number.isFinite(height)) continue;
      const onSurface = airborne === 0 && height === skierHeight;
      const point = { x, height, angle: onSurface ? surfaceAngle : undefined, tick, file, sourceCase };
      if (tick === 2 && phase === 1 && onSurface) hill.gate ??= point;
      if (x > hill.lipX && x < hill.outrunX) {
        if (!hill.landingHeights.has(x)) hill.landingHeights.set(x, point);
      } else if (x > hill.outrunX && onSurface && !hill.outrunHeights.has(x)) {
        hill.outrunHeights.set(x, point);
      }
    }
  }
}

for (const name of [
  'registered-hill-replays-dos.json.gz', 'cross-hill-jump-dos.json.gz', 'cross-hill-clean-rollout-dos.json.gz',
  'cross-hill-fall-rollout-dos.json.gz',
]) collectHeights(name);
collectHeights('finland-k105-early-scoring-sweep-dos.json.gz', 105);

const finlandSlopeFile = 'finland-k105-subtick-buttons-dos.json.gz';
const practiceSlopeFile = 'cross-hill-practice-browser-dos.json.gz';
byKPoint.get(105).slopeRun = {
  file: finlandSlopeFile, sourceCase: 'distance-probe', evidence: readFixture(finlandSlopeFile).distanceEvidence,
};
for (const { hill, distanceEvidence } of readFixture(practiceSlopeFile)) {
  byKPoint.get(hill).slopeRun = { file: practiceSlopeFile, sourceCase: 'distance-probe', evidence: distanceEvidence };
}

// Keep representative native queries across the observed x span of each section.
function representativePoints(samples, fractions) {
  if (!samples.size) return [];
  const points = [...samples.values()].sort((a, b) => a.x - b.x);
  const first = points[0].x;
  const span = points.at(-1).x - first;
  return fractions.map(fraction => {
    const target = first + fraction * span;
    return points.reduce((closest, point) => Math.abs(point.x - target) < Math.abs(closest.x - target) ? point : closest);
  });
}

const rows = [[
  'hill_id', 'hill', 'k_point', 'section', 'sample', 'x', 'height', 'slope', 'surface_angle_rad',
  'dos_tick', 'source_fixture', 'source_case',
]];

function add(hill, section, sample, { x, height, slope, angle, tick, file, sourceCase }) {
  assert.ok([x, height, slope, angle].filter(value => value !== undefined).every(value =>
    Number.isFinite(value) && Math.fround(value) === value), `K${hill.kPoint} ${section} ${sample}`);
  rows.push([hill.id, hill.name, hill.kPoint, section, sample, x, height, slope, angle, tick, `fixtures/${file}`, sourceCase]);
}

function addProbeSamples(hill, section, samples, capture, file) {
  for (const sample of samples) {
    const bits = Buffer.alloc(12);
    [sample.x, sample.height, sample.slope ?? sample.angle].forEach((value, index) => bits.writeFloatBE(value, 4 * index));
    assert.equal(bits.toString('hex'), sample.bits.join(''), `K${hill.kPoint} ${section} ${sample.point}`);
    add(hill, section, sample.point, {
      ...sample, tick: capture.observedTick, file, sourceCase: `probe-${capture.cycles}-cycles`,
    });
  }
}

const landingFractions = [0.25, 0.5, 0.75];
const landingLabels = ['quarter-x', 'midpoint-x', 'three-quarter-x'];

for (const hill of roster) {
  assert.ok(hill.gate, `Missing gate for K${hill.kPoint}`);
  add(hill, 'inrun', 'gate', hill.gate);
  for (const { name, samples } of hill.inrun.boundaries) addProbeSamples(hill, name, samples, hill.inrun, inrunFile);
  const landing = representativePoints(hill.landingHeights, landingFractions);
  assert.equal(new Set(landing.map(point => point.x)).size, 3, `Landing samples for K${hill.kPoint}`);
  for (const [i, point] of landing.entries()) add(hill, 'landing', landingLabels[i], point);

  assert.ok(hill.slopeRun, `Missing landing slope capture for K${hill.kPoint}`);
  const { file, sourceCase, evidence } = hill.slopeRun;
  assert.equal(evidence.start, hill.lipX);
  const slopes = new Map();
  integrateMeasuredSlopes(evidence.start, evidence.end, decodeMeasuredSlopes(evidence), (x, _origin, slope) => {
    if (x < hill.outrunX) slopes.set(x, { x, slope, tick: evidence.tick, file, sourceCase });
  });
  const slopePoints = representativePoints(slopes, landingFractions);
  assert.equal(new Set(slopePoints.map(point => point.x)).size, 3, `Landing slopes for K${hill.kPoint}`);
  for (const [i, point] of slopePoints.entries()) add(hill, 'landing-slope', landingLabels[i], point);

  addProbeSamples(hill, 'outrun-join', hill.outrun.samples, hill.outrun, outrunFile);
  if (hill.outrunInterior) {
    addProbeSamples(hill, 'outrun', hill.outrunInterior.samples, hill.outrunInterior, interiorFile);
    continue;
  }
  const rollout = representativePoints(hill.outrunHeights, [0.25, 0.75]);
  assert.equal(new Set(rollout.map(point => point.x)).size, 2, `Outrun samples for K${hill.kPoint}`);
  for (const [i, point] of rollout.entries()) add(hill, 'outrun', ['quarter-x', 'three-quarter-x'][i], point);
}

function csvCell(value) {
  const cell = Object.is(value, -0) ? '-0' : String(value ?? '');
  return /[",\r\n]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell;
}

process.stdout.write(rows.map(row => row.map(csvCell).join(',')).join('\n') + '\n');
