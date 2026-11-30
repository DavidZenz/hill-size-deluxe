import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import probe from './dos-terrain-boundary-probe.cjs';

const dos = readFileSync(new URL('../DSJ.EXE', import.meta.url));
const readFixture = name => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url)));
const fixture = readFixture('dos-outrun-boundaries');
const initial = readFixture('hill-initializer-evidence');
const roster = cases => cases.map(({ hillK, replaySha256 }) => [hillK, replaySha256]);
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

function assertAdjacentSamples(samples, measure, description) {
  assert.deepEqual(samples.map(({ point }) => point), ['before', 'at', 'after']);
  const joinBits = parseInt(samples[1].bits[0], 16);
  for (const [index, sample] of samples.entries()) {
    const values = Buffer.alloc(12);
    for (const [field, value] of [sample.x, sample.height, sample[measure]].entries()) {
      assert.ok(Number.isFinite(value));
      values.writeFloatBE(value, 4 * field);
    }
    assert.equal(values.readUInt32BE(), joinBits + index - 1, `adjacent coordinate ${description}`);
    assert.equal(values.toString('hex'), sample.bits.join(''));
  }
}

test('the DOS terrain probes preserve the original routines and memory allocation', () => {
  const before = Buffer.from(dos);
  const originalHeader = before.readUInt16LE(8) * 16;
  const oldPayload = before.subarray(originalHeader);
  const hook = 0x23de6 - originalHeader;
  for (const [mode, relocationCount] of [['outrun', 4], ['inrun', 8], ['outrun-interior', 6]]) {
    const instrumented = probe.withTerrainBoundaryProbe(dos, 80, mode);
    const instrumentedHeader = instrumented.readUInt16LE(8) * 16;
    assert.equal(instrumented.readUInt16LE(6), before.readUInt16LE(6) + relocationCount);
    const newPayload = instrumented.subarray(instrumentedHeader);
    assert.deepEqual(newPayload.subarray(0, hook), oldPayload.subarray(0, hook));
    assert.deepEqual(newPayload.subarray(hook + 5, oldPayload.length), oldPayload.subarray(hook + 5));
    assert.equal(newPayload[hook], 0xea);
    assert.deepEqual(instrumented.subarray(0x0e, 0x12), before.subarray(0x0e, 0x12));
    for (const offset of [0x0a, 0x0c]) {
      assert.equal(newPayload.length / 16 + instrumented.readUInt16LE(offset),
        oldPayload.length / 16 + before.readUInt16LE(offset));
    }
  }
  assert.deepEqual(dos, before);
});

test('two native DOS sessions agree at all 96 measured outrun coordinates', () => {
  assert.equal(fixture.executableSha256, sha256(dos));
  assert.deepEqual(roster(fixture.cases), roster(initial.cases));
  for (const { hillK, captures } of fixture.cases) {
    assert.deepEqual(captures.map(({ cycles }) => cycles), [100000, 65000]);
    const [first, second] = captures;
    assert.deepEqual(first.samples, second.samples, `repeat samples on K${hillK}`);
    assertAdjacentSamples(first.samples, 'slope', `on K${hillK}`);
  }
});

test('native DOS inrun and lip samples span each join on all 32 hills', () => {
  const inrun = readFixture('dos-inrun-boundaries');
  assert.equal(inrun.executableSha256, sha256(dos));
  assert.deepEqual(roster(inrun.cases), roster(initial.cases));
  assert.deepEqual(inrun.cases.filter(({ repeat }) => repeat).map(({ hillK }) => hillK).sort((a, b) => a - b),
    [50, 105, 160, 250]);
  const names = ['flat-to-straight', 'straight-to-curve', 'takeoff-lip'];
  for (const { hillK, capture, repeat } of inrun.cases) {
    assert.equal(capture.cycles, 100000);
    if (repeat) {
      assert.equal(repeat.cycles, 65000);
      assert.deepEqual(repeat.boundaries, capture.boundaries);
    }
    assert.deepEqual(capture.boundaries.map(({ name }) => name), names);
    let previousX = 0;
    for (const { name, samples } of capture.boundaries) {
      assertAdjacentSamples(samples, name === 'takeoff-lip' ? 'angle' : 'slope', `on K${hillK} at ${name}`);
      assert.ok(samples[0].x > previousX);
      previousX = samples.at(-1).x;
    }
    const flat = capture.boundaries[0].samples;
    assert.equal(flat[0].slope, 0);
    assert.equal(flat[1].slope, flat[2].slope);
    assert.ok(flat[1].slope < 0);
    const lip = capture.boundaries[2].samples;
    assert.ok(lip[1].height < lip[0].height);
  }
});

test('two native DOS runs agree on interior outrun samples for the nine hills without replay coverage', () => {
  const interior = readFixture('dos-outrun-interior');
  assert.equal(interior.executableSha256, sha256(dos));
  assert.deepEqual(interior.cases.map(({ hillK }) => hillK), [50, 60, 70, 75, 80, 90, 135, 145, 160]);
  for (const { hillK, replaySha256, captures } of interior.cases) {
    const join = fixture.cases.find(item => item.hillK === hillK);
    const joinX = join.captures[0].samples[1].x;
    assert.equal(replaySha256, join.replaySha256);
    assert.deepEqual(captures.map(({ cycles }) => cycles), [100000, 65000]);
    const [first, second] = captures;
    assert.deepEqual(first.samples, second.samples, `repeat samples on K${hillK}`);
    assert.deepEqual(first.samples.map(({ point }) => point), ['plus-5', 'plus-15']);
    for (const [index, { x, height, slope, bits }] of first.samples.entries()) {
      assert.equal(x, Math.fround(joinX + [5, 15][index]));
      const raw = Buffer.alloc(12);
      [x, height, slope].forEach((value, field) => {
        assert.ok(Number.isFinite(value));
        raw.writeFloatBE(value, 4 * field);
      });
      assert.equal(raw.toString('hex'), bits.join(''));
    }
  }
});
