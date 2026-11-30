import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { makeFinlandStressProbe } from './replay.mjs';
import { compareReplay } from './takeoff-sweep-compare.mjs';
import { playFinlandReplay } from './finland-jump.mjs';

const source = readFileSync(new URL('../EXAMPLE.RPL', import.meta.url));
const archive = new URL('./fixtures/finland-k105-stress-dos.json.gz', import.meta.url);
const traces = new Map(JSON.parse(gunzipSync(readFileSync(archive))).map(({ name, fields, rows }) =>
  [name, rows.map(row => Object.fromEntries(fields.map((field, index) => [field, row[index]])))]));

test('stress captures include all DOS ticks through contact and verify the replayed inputs', () => {
  const contactTicks = {
    'missed-takeoff': 431, 'pitch-down': 599, 'pitch-up': 554,
    'strong-headwind': 691, 'strong-tailwind': 635,
  };
  for (const [name, contactTick] of Object.entries(contactTicks)) {
    const dos = traces.get(name);
    assert.equal(dos.length, contactTick - 1, name);
    dos.forEach((row, index) => assert.equal(row.tick, index + 2, name));
    const result = compareReplay(name, makeFinlandStressProbe(source, name), dos, true);
    assert.equal(result.inputDifference, null, name);
    assert.equal(result.simulatorError, null, name);
    assert.equal(result.contactTickQualified, true, name);
    assert.equal(result.dos.contact.tick, contactTick, name);
    assert.equal(result.status, 'match', name);
  }
});

test('missed takeoff and extreme upward pitch retain their templates and match the impact joints', () => {
  const path = new URL('./fixtures/finland-k105-stress-touchdown.ndjson', import.meta.url);
  const cases = readFileSync(path, 'utf8').trim().split('\n').map(JSON.parse);
  assert.deepEqual(cases.map(entry => entry.name), ['missed-takeoff', 'pitch-up']);
  for (const { name, ticks } of cases) {
    const jump = [...playFinlandReplay(makeFinlandStressProbe(source, name))].slice(-2);
    const actual = jump.map(({ tick, animation }) => {
      const { template, secondExtension, posture, impact } = animation;
      const { firstBend, secondBend, torso, torsoTarget } = posture;
      return { tick, template, secondExtension, firstBend, secondBend, torso, torsoTarget, impact };
    });
    assert.deepEqual(actual, ticks, name);
  }
});

test('missed takeoff has no starting press for the takeoff coverage marker', () => {
  const dos = traces.get('missed-takeoff');
  // Introduce a detector probe before release so this test is independent of
  // the simulator's current late-takeoff and fall behavior.
  const probe = dos.map(row => row.tick === 300 ? { ...row, angle1: 0 } : row);
  const result = compareReplay('missed-takeoff', makeFinlandStressProbe(source, 'missed-takeoff'), probe, true);
  assert.equal(result.firstDifference.tick, 300);
  assert.equal(result.firstDifference.consecutiveSinceTakeoffPress, null);
  assert.equal(result.dosContactFlags.fallType, 5);
});
