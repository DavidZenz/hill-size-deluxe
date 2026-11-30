import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { decodeReplay, makeTakeoffTimingProbe } from './replay.mjs';
import { playFinlandReplay } from './finland-jump.mjs';
import { readRows } from './takeoff-sweep-compare.mjs';
import capture from './reference-capture.cjs';

const load = name => readFileSync(new URL('./fixtures/' + name, import.meta.url));
const recorded = load('finland-k105-takeoff-sweep.ndjson').toString().trim().split('\n').map(JSON.parse);
const results = new Map(recorded.map(result => [result.name, result]));
const original = readFileSync(new URL('../EXAMPLE.RPL', import.meta.url));

test('all 96 schedules matched DOS through first contact in the complete sweep', () => {
  assert.equal(recorded.length, 96);
  for (let start = 322; start <= 353; start++) {
    for (const delay of [0, 1, 3]) {
      const name = start + '-' + delay;
      const observation = results.get(name);
      const probe = makeTakeoffTimingProbe(original, start, delay);
      assert.equal(observation.replaySha256, createHash('sha256').update(probe).digest('hex'), name);
      assert.equal(observation.releaseTickQualified, true, name);
      assert.equal(observation.contactTickQualified, true, name);
      assert.equal(observation.status, 'match', name);
      assert.deepEqual(observation.conflictTicks, [], name);
      assert.equal(observation.inputDifference, null, name);
      assert.equal(observation.missingTickCount, 0, name);
      assert.deepEqual(observation.dosCoverage, {
        throughTick: observation.dos.contact.tick,
        observedTicks: observation.dos.contact.tick - 1,
        missingTicks: 0,
      }, name);
      assert.equal(observation.comparedTicks,
        Math.min(observation.dos.contact.tick, observation.simulator.contact.tick) - 1, name);
    }
  }
});

test('touchdown reproduces the DOS ski yaw, stance and takeoff timing', () => {
  const observations = load('finland-k105-touchdown.ndjson').toString().trim().split('\n').map(JSON.parse);
  assert.equal(observations.length, 13);
  for (const { takeoffTick, rightDelay, samples } of observations) {
    const name = takeoffTick + '-' + rightDelay;
    const expected = new Map(samples.map(({ tick, ...values }) => [tick, values]));
    const bytes = makeTakeoffTimingProbe(original, takeoffTick, rightDelay);
    for (const jump of playFinlandReplay(bytes)) {
      if (!expected.has(jump.tick)) continue;
      const actual = { takeoffTime: jump.takeoffTime, ...jump.animation };
      for (const [field, value] of Object.entries(expected.get(jump.tick))) {
        assert.equal(actual[field], value, name + ', tick ' + jump.tick + ', ' + field);
      }
      assert.equal(jump.finished, jump.tick === samples.at(-1).tick, name);
      expected.delete(jump.tick);
    }
    assert.equal(expected.size, 0, name);
  }
});

test('each gap recovered in the sweep has a qualified DOS observation with the expected input', () => {
  const captures = JSON.parse(gunzipSync(load('finland-k105-takeoff-gap-observations.json.gz')));
  assert.equal(captures.length, 11);
  let samples = 0;
  for (const { name, rows } of captures) {
    const [start, delay] = name.split('-').map(Number);
    const observed = results.get(name);
    const replay = decodeReplay(makeTakeoffTimingProbe(original, start, delay));
    const ticks = new Set();
    for (const row of rows) {
      assert.ok(capture.isDrawingSample(row.cs, row.ip), name);
      assert.ok(row.tick >= 2 && row.tick < observed.dos.contact.tick, name);
      assert.ok(!ticks.has(row.tick), name);
      ticks.add(row.tick);
      const { left, right, motionY } = replay.inputAt(row.tick);
      assert.deepEqual([row.left, row.right, row.motion_y], [left, right, motionY], name);
      samples++;
    }
  }
  assert.equal(samples, 28);
});

test('ski pitch keeps its active target and rate across physical release', () => {
  const path = new URL('./fixtures/finland-k105-release-pitch.csv', import.meta.url);
  const scenarios = new Map();
  for (const row of readRows(path)) {
    const name = row.takeoff_tick + '-' + row.right_delay;
    const rows = scenarios.get(name) ?? [];
    rows.push(row);
    scenarios.set(name, rows);
  }
  assert.equal(scenarios.size, 6);
  for (const [name, rows] of scenarios) {
    const { takeoff_tick: start, right_delay: delay } = rows[0];
    const expected = new Map(rows.map(row => [row.tick, row]));
    const end = rows.at(-1).tick;
    for (const jump of playFinlandReplay(makeTakeoffTimingProbe(original, start, delay))) {
      const dos = expected.get(jump.tick);
      if (!dos) continue;
      const { motion, animation } = jump;
      const actual = {
        phase: jump.phase, airborne: Number(motion.airborne), surface_angle: motion.surfaceAngle,
        angle1: animation.firstSurfaceAngle, angle2: animation.secondSurfaceAngle,
        p5334: animation.firstPitchTarget, p5358: animation.secondPitchTarget,
        p537c: animation.firstPitchRate, p53a0: animation.secondPitchRate,
        x: motion.x, height: motion.height, vx: motion.velocityX, vy_down: motion.velocityDown,
      };
      for (const [field, value] of Object.entries(actual)) {
        assert.equal(value, dos[field], name + ', tick ' + jump.tick + ', ' + field);
      }
      expected.delete(jump.tick);
      if (jump.tick === end) break;
    }
    assert.equal(expected.size, 0, name);
  }
});
