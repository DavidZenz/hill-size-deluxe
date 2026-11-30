import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { playFinlandReplay } from './finland-jump.mjs';
import { advanceFinlandFlightStyle, evaluateFinlandJudging } from './finland-judging.mjs';
import { startFinlandRollout, stepFinlandRollout } from './finland-rollout.mjs';
import { stepFinlandMotion } from './inrun.mjs';
import { makeFinlandImpactProbe, makeFinlandJudgingProbe, makeFinlandStressProbe, makeSingleButtonTakeoffProbe } from './replay.mjs';
import { stepWind } from './wind.mjs';

const fixture = new URL('./fixtures/finland-k105-rollout-dos.json.gz', import.meta.url);
const { columns, runs, joints: archivedJoints } = JSON.parse(gunzipSync(readFileSync(fixture)));
const supplemental = ['rebound', 'impact'].map(name => JSON.parse(gunzipSync(readFileSync(
  new URL(`./fixtures/finland-k105-${name}-dos.json.gz`, import.meta.url),
))));
const replay = readFileSync(new URL('../EXAMPLE.RPL', import.meta.url));

const motionFields = {
  x: 'x', height: 'height', velocityX: 'vx', velocityDown: 'vy_down', speed: 'p525c',
  previousGroundX: 'p524c', surfaceAngle: 'surface_angle', initialHeight: 'p5288',
  initialSpeed: 'p528c', energyLoss: 'p5294', impactSpeed: 'p5299', impactAngle: 'p529d',
};
const animationFields = {
  template: 'p52aa', elapsed: 'p52ac', bodyScale: 'body_scale',
  firstSurfaceAngle: 'angle1', secondSurfaceAngle: 'angle2',
  firstPitchTarget: 'p5334', secondPitchTarget: 'p5358', firstPitchRate: 'p537c', secondPitchRate: 'p53a0',
  yaw: 'p52c0', secondYaw: 'p52ec', firstYawTarget: 'p5330', secondYawTarget: 'p5354',
  firstYawRate: 'p5378', secondYawRate: 'p539c',
  animationParameter: 'p52b0', stanceTarget: 'p5320', stanceRate: 'p53c0',
};
const windFields = {
  x: 'wind_x', y: 'wind_y', speed: 'wind_magnitude', angle: 'wind_angle',
  variation: 'wind_scale', seed: 'rng',
};
const bendFields = {
  firstBend: 'p52c8', secondBend: 'p52f4', firstBendTarget: 'p5338', secondBendTarget: 'p535c',
  firstBendRate: 'p5380', secondBendRate: 'p53a4',
};
const secondStanceFields = {
  secondExtension: 'p52b8', secondStanceTarget: 'p5328',
};
const torsoFields = { pitch: 'torso_pitch', target: 'torso_target', rate: 'torso_rate' };

function checkFields(actual, reference, fields) {
  for (const [property, column] of Object.entries(fields)) {
    assert.equal(actual[property], reference[column], `tick ${reference.tick}, ${column}`);
  }
}

function checkMotion(actual, reference) {
  checkFields(actual, reference, motionFields);
  assert.equal(Number(actual.airborne), reference.airborne, `tick ${reference.tick}, airborne`);
}

for (const [name, contactTick, stopTick, firstRolloutEnd, bytes] of [
  ['clean', 693, 1131, 1131, replay],
  ['parallel', 695, 1131, 1131, makeFinlandJudgingProbe(replay, 'parallel')],
  ['equal-marks', 696, 1130, 1130, makeFinlandJudgingProbe(replay, 'equal-marks')],
  ['fall', 529, 1205, 1205, makeSingleButtonTakeoffProbe(replay)],
  ['missed-takeoff', 431, 1208, 560, makeFinlandStressProbe(replay, 'missed-takeoff')],
  ['pitch-up', 554, 1283, 647, makeFinlandStressProbe(replay, 'pitch-up')],
  ['impact-1', 557, 1260, 660, makeFinlandImpactProbe(replay, 1)],
  ['impact-2', 667, 1165, 744, makeFinlandImpactProbe(replay, 2)],
  ['impact-3', 444, 1239, 586, makeFinlandImpactProbe(replay, 3)],
]) {
  const expectsRecontact = firstRolloutEnd < stopTick;
  const archive = supplemental.find(({ traces }) => traces[name]);
  const fields = runs[name] ? columns : archive.fields;
  const samples = (runs[name] ?? archive.traces[name])
    .map(sample => Object.fromEntries(fields.map((key, i) => [key, sample[i]])))
    .filter(sample => sample.tick >= contactTick);
  const jointTrace = archivedJoints[name];

  test(`Finland ${name} rollout matches through tick ${firstRolloutEnd} from replay input`, () => {
    let contact;
    let flight = { cost: 0, airSeconds: 0, prepSeconds: 0 };
    for (const frame of playFinlandReplay(bytes)) {
      flight = advanceFinlandFlightStyle(flight, contact, frame.motion);
      contact = frame;
    }
    assert.equal(contact.tick, contactTick);
    assert.equal(contact.animation.impact.fallType, samples[0].p4cb4);
    const { postResultSeed } = evaluateFinlandJudging(contact, flight);
    assert.equal(postResultSeed, samples[0].rng);
    let state = startFinlandRollout(contact, postResultSeed);
    for (let index = 0; index <= firstRolloutEnd - contactTick; index++) {
      const sample = samples[index];
      assert.equal(state.tick, sample.tick);
      checkMotion(state.motion, sample);
      checkFields(state.animation, sample, animationFields);
      checkFields(state.wind, sample, windFields);
      assert.equal(state.phase, sample.phase);
      assert.equal(state.pose, sample.pose);
      assert.equal(Number(state.motion.releasePending), sample.release_pending, `tick ${sample.tick}, release`);
      assert.equal(state.motion.impulseUp, sample.p4c88, `tick ${sample.tick}, upward impulse`);
      assert.equal(state.motion.impulseX, sample.p4c84, `tick ${sample.tick}, horizontal impulse`);
      const touchedGround = index === 0 || (Boolean(samples[index - 1].airborne) && !sample.airborne);
      assert.equal(state.motion.touchedGround, touchedGround, `tick ${sample.tick}, contact`);
      assert.equal(state.status, sample.tick === stopTick ? 'stopped' : 'rolling', `tick ${sample.tick}, status`);
      if (jointTrace || expectsRecontact) {
        const joints = jointTrace
          ? Object.fromEntries(jointTrace.columns.map((key, column) => [key, jointTrace.rows[index][column]]))
          : sample;
        assert.equal(joints.tick, sample.tick);
        assert.ok(state.animation.bends, `tick ${sample.tick}, knee state`);
        checkFields(state.animation.bends, joints, bendFields);
        checkFields(state.animation, joints, secondStanceFields);
        assert.equal(state.animation.secondStanceRate ?? state.animation.stanceRate, joints.p53c8);
        if (jointTrace) {
          checkFields(state.animation.torso, joints, torsoFields);
          assert.equal(state.delayedReboundCount, joints.delayed_rebound_count);
        }
      }
      state = stepFinlandRollout(state);
    }
    if (expectsRecontact) {
      const recontact = samples[firstRolloutEnd - contactTick + 1];
      assert.equal(state.status, 'rolling');
      assert.equal(state.tick, recontact.tick);
      assert.equal(state.motion.touchedGround, true);
      checkMotion(state.motion, recontact);
    } else {
      assert.equal(state.status, 'stopped');
      assert.equal(state.tick, stopTick);
    }
  });

  test(`Finland ${name} motion matches every DOS step through stop using recorded driver state`, () => {
    assert.equal(samples.length, stopTick - contactTick + 1);
    for (const [index, sample] of samples.entries()) {
      assert.equal(sample.tick, contactTick + index);
      assert.equal(sample.result_latch, 1);
      assert.equal(!sample.airborne && sample.p525c <= 0.01, sample.tick === stopTick);
      if (index === 0) continue;
      const previous = samples[index - 1];
      const wind = stepWind(Object.fromEntries(
        Object.entries(windFields).map(([property, column]) => [property, previous[column]]),
      ), sample.tick);
      const state = Object.fromEntries(
        Object.entries(motionFields).map(([property, column]) => [property, previous[column]]),
      );
      const next = stepFinlandMotion({
        ...state, timeStep: previous.dt, mass: previous.mass,
        airborne: Boolean(previous.airborne), releasePending: Boolean(previous.release_pending),
        impulseX: previous.p4c84, impulseUp: previous.p4c88,
        pose: previous.pose, bodyScale: previous.body_scale, groundAnimation: previous.p52aa,
        firstSurfaceAngle: previous.angle1, secondSurfaceAngle: previous.angle2,
        windSpeed: wind.speed, windAngle: wind.angle,
      });
      checkMotion(next, sample);
    }
  });
}
