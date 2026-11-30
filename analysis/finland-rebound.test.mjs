import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { advanceFinlandFlightStyle, evaluateFinlandJudging } from './finland-judging.mjs';
import { playFinlandReplay } from './finland-jump.mjs';
import { startFinlandRollout, stepFinlandRollout } from './finland-rollout.mjs';
import { makeFinlandImpactProbe, makeFinlandStressProbe, makeSingleButtonTakeoffProbe } from './replay.mjs';

const original = readFileSync(new URL('../EXAMPLE.RPL', import.meta.url));
const archives = ['rebound', 'impact'].map(name => JSON.parse(gunzipSync(readFileSync(
  new URL(`./fixtures/finland-k105-${name}-dos.json.gz`, import.meta.url),
))));
const torsoTargets = JSON.parse(readFileSync(
  new URL('./fixtures/finland-k105-torso-targets.json', import.meta.url), 'utf8',
));
function simulateFirstRebound(bytes, start) {
  let contact;
  let flight = { cost: 0, airSeconds: 0, prepSeconds: 0 };
  for (const frame of playFinlandReplay(bytes)) {
    flight = advanceFinlandFlightStyle(flight, contact, frame.motion);
    contact = frame;
  }
  const { postResultSeed } = evaluateFinlandJudging(contact, flight);
  let state = startFinlandRollout(contact, postResultSeed);
  while (state.tick < start && state.status === 'rolling') state = stepFinlandRollout(state);
  assert.equal(state.tick, start);
  assert.equal(state.phase, 12);
  assert.equal(state.motion.releasePending, true);
  return state;
}

function checkSample(state, row) {
  const { motion, animation: angles, wind } = state;
  const predicted = {
    x: motion.x, height: motion.height, vx: motion.velocityX, vy_down: motion.velocityDown,
    airborne: Number(motion.airborne), p525c: motion.speed, p524c: motion.previousGroundX,
    surface_angle: motion.surfaceAngle, p5288: motion.initialHeight, p528c: motion.initialSpeed,
    p5294: motion.energyLoss, p5299: motion.impactSpeed, p529d: motion.impactAngle,
    p4c84: motion.impulseX, p4c88: motion.impulseUp, release_pending: Number(motion.releasePending),
    p52ac: angles.elapsed, delayed_rebound_count: state.delayedReboundCount,
    wind_x: wind.x, wind_y: wind.y, wind_magnitude: wind.speed, wind_angle: wind.angle,
    wind_scale: wind.variation, rng: wind.seed,
    angle1: angles.firstSurfaceAngle, angle2: angles.secondSurfaceAngle,
    p52c0: angles.yaw, p52ec: angles.secondYaw,
    p5330: angles.firstYawTarget, p5354: angles.secondYawTarget,
    p5378: angles.firstYawRate, p539c: angles.secondYawRate,
    p5334: angles.firstPitchTarget, p5358: angles.secondPitchTarget,
    p537c: angles.firstPitchRate, p53a0: angles.secondPitchRate,
    torso_pitch: angles.torso.pitch,
    p52c8: angles.bends.firstBend, p52f4: angles.bends.secondBend,
    p5338: angles.bends.firstBendTarget, p535c: angles.bends.secondBendTarget,
    p5380: angles.bends.firstBendRate, p53a4: angles.bends.secondBendRate,
    p52b0: angles.animationParameter, p52b8: angles.secondExtension,
    p5320: angles.stanceTarget, p5328: angles.secondStanceTarget,
    p53c0: angles.stanceRate, p53c8: angles.secondStanceRate,
  };
  for (const [field, value] of Object.entries(predicted)) {
    assert.equal(value, row[field], `tick ${row.tick}, ${field}`);
  }
}

for (const [name, fallType, start, stop, immediate, delayed, bytes] of [
  ['one-button', 4, 542, 1205, [631, 676, 714], [807, 888, 970], makeSingleButtonTakeoffProbe(original)],
  ['missed-takeoff', 5, 444, 1208, [], [574, 668, 732], makeFinlandStressProbe(original, 'missed-takeoff')],
  ['pitch-up', 4, 567, 1283, [], [675, 750, 820], makeFinlandStressProbe(original, 'pitch-up')],
  ['impact-1', 1, 582, 1260, [], [699, 787, 871], makeFinlandImpactProbe(original, 1)],
  ['impact-2', 2, 699, 1165, [810], [771, 891, 964], makeFinlandImpactProbe(original, 2)],
  ['impact-3', 3, 478, 1239, [587, 818], [703, 775, 908], makeFinlandImpactProbe(original, 3)],
]) {
  test(`Finland ${name} motion and joint targets match DOS through stop from replay input`, () => {
    const { fields, traces } = archives.find(({ traces }) => traces[name]);
    const samples = traces[name].map(row => Object.fromEntries(fields.map((field, index) => [field, row[index]])))
      .filter(row => row.phase === 12);
    const triggers = { immediate: [], delayed: [] };
    assert.equal(samples.length, stop - start + 1);
    let state = simulateFirstRebound(bytes, start);
    const torsoFrames = new Map(torsoTargets[name].map(frame => [frame.tick, frame]));
    const checkedFrames = [];
    for (const [index, row] of samples.entries()) {
      if (index > 0) {
        state = stepFinlandRollout(state);
        if (state.motion.releasePending) {
          const trigger = state.motion.touchedGround ? 'immediate' : 'delayed';
          triggers[trigger].push(state.tick);
        }
      }
      assert.equal(row.tick, start + index);
      assert.equal(state.tick, row.tick);
      assert.equal(state.phase, row.phase);
      assert.equal(state.animation.impact.fallType, fallType);
      assert.equal(row.p4cb4, fallType);
      assert.equal(state.pose, row.pose);
      assert.equal(state.animation.bodyScale, row.body_scale);
      assert.equal(state.animation.template, row.p52aa);
      const expectedTorso = torsoFrames.get(state.tick);
      if (expectedTorso) {
        assert.equal(state.animation.torso.target, expectedTorso.target, `tick ${state.tick}, torso target`);
        assert.equal(state.animation.torso.rate, expectedTorso.rate, `tick ${state.tick}, torso rate`);
        checkedFrames.push(state.tick);
      }
      checkSample(state, row);
      assert.equal(state.status, row.tick === stop ? 'stopped' : 'rolling');
    }
    assert.equal(stepFinlandRollout(state), state);
    assert.deepEqual(triggers, { immediate, delayed });
    assert.deepEqual(checkedFrames, [...torsoFrames.keys()]);
  });
}
