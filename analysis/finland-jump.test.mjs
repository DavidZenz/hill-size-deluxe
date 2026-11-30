import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createFinlandJump, playFinlandReplay, stepFinlandJump } from './finland-jump.mjs';
import { decodeReplay, makeSingleButtonTakeoffProbe } from './replay.mjs';

const bytes = readFileSync(new URL('../EXAMPLE.RPL', import.meta.url));
function readReference(name) {
  const file = readFileSync(new URL('./fixtures/' + name, import.meta.url), 'utf8');
  const [header, ...rows] = file.trim().split(/\r?\n/);
  const fields = header.split(',');
  return new Map(rows.map(row => {
    const values = row.split(',').map(Number);
    const sample = Object.fromEntries(fields.map((field, i) => [field, values[i]]));
    return [sample.tick, sample];
  }));
}

test('EXAMPLE.RPL reproduces the DOS jump from the stationary gate through first contact', t => {
  const reference = readReference('finland-k105-example.csv');
  let previous, samples = 0, comparisons = 0;
  for (const jump of playFinlandReplay(bytes)) {
    const { tick, motion: m, animation: a, wind: w } = jump;
    const expected = reference.get(tick);
    assert.ok(expected, 'DOS reference at tick ' + tick);
    const calculated = {
      phase: jump.phase, airborne: Number(m.airborne), pose: jump.pose,
      x: m.x, height: m.height, vx: m.velocityX, vy_down: m.velocityDown, p524c: m.previousGroundX,
      surface_angle: m.surfaceAngle, p5288: m.initialHeight, p528c: m.initialSpeed,
      p525c: m.speed, p5294: m.energyLoss, p5299: m.impactSpeed, p529d: m.impactAngle,
      p4c80: jump.lastImpulse, p4c84: m.impulseX, p4c88: m.impulseUp, p4c67: jump.takeoffTime,
      p4c55: jump.gateSeconds, p5d1c: jump.startSteps, p4c8e: jump.landingOffset,
      angle1: a.firstSurfaceAngle, angle2: a.secondSurfaceAngle, body_scale: a.bodyScale,
      p52c0: a.yaw, p52ec: a.secondYaw, p52b0: a.animationParameter, p52aa: a.template, p52ac: a.elapsed,
      wind_x: w.x, wind_y: w.y, wind_magnitude: w.speed, wind_angle: w.angle,
      wobble1: jump.wobble[0], wobble2: jump.wobble[1], wobble3: jump.wobble[2], wobble4: jump.wobble[3],
      distance: jump.result?.distance ?? 0, scoring_distance: jump.result?.scoringDistance ?? 0,
    };
    // DOS also draws for style judging after impact on the contact tick.
    if (!jump.finished) calculated.rng = w.seed;
    if (previous?.motion.airborne) Object.assign(calculated, {
      f5274: m.bodyForce, f5278: m.firstForce, f527c: m.secondForce,
      f5280: m.upwardForce, f5284: m.dragForce,
    });
    for (const [name, value] of Object.entries(calculated)) {
      assert.equal(value, expected[name], 'tick ' + tick + ', ' + name);
      comparisons++;
    }
    previous = jump;
    samples++;
  }
  assert.equal(samples, 692);
  assert.equal(previous.tick, 693);
  assert.equal(previous.motion.touchedGround, true);
  assert.deepEqual(previous.result, { distance: 109.25, scoringDistance: 109 });
  t.diagnostic(comparisons + ' exact field comparisons across ' + samples + ' consecutive DOS ticks.');
});

test('one takeoff button reproduces a different DOS trajectory with the same wind and mouse motion', t => {
  const probe = makeSingleButtonTakeoffProbe(bytes);
  const replay = decodeReplay(probe);
  const reference = readReference('finland-k105-one-button.csv');
  // The modified input file retains the original result text and end tick.
  assert.equal(replay.distanceText, '109.25');
  assert.equal(replay.motionEndTick, 693);
  const hash = createHash('sha256');
  let last, steps = 0;
  for (const jump of playFinlandReplay(probe)) {
    const { motion: m, animation: a } = jump;
    const distance = jump.result?.distance ?? 0;
    const scoringDistance = jump.result?.scoringDistance ?? 0;
    const fields = [m.x, m.height, m.velocityX, m.velocityDown, a.firstSurfaceAngle,
      a.secondSurfaceAngle, a.bodyScale, jump.pose, jump.phase, distance, scoringDistance];
    const packed = Buffer.alloc(fields.length * 4);
    fields.forEach((value, i) => packed.writeFloatLE(value, i * 4));
    hash.update(packed);
    const sample = reference.get(jump.tick);
    if (sample) {
      const input = replay.inputAt(jump.tick);
      const actual = {
        left: input.left, right: input.right, motion_y: input.motionY, airborne: Number(m.airborne),
        x: m.x, height: m.height, vx: m.velocityX, vy_down: m.velocityDown,
        p4c84: m.impulseX, p4c88: m.impulseUp, p4c8e: jump.landingOffset, p525c: m.speed,
        p5299: m.impactSpeed, p529d: m.impactAngle, p52b0: a.animationParameter, p52c0: a.yaw,
        p52ec: a.secondYaw, p52aa: a.template, p52ac: a.elapsed, distance, scoring_distance: scoringDistance,
      };
      for (const [field, value] of Object.entries(actual)) {
        assert.equal(value, sample[field], 'one-button tick ' + jump.tick + ', ' + field);
      }
    }
    steps++;
    last = jump;
  }
  assert.equal(steps, 528);
  assert.equal(last.tick, 529);
  assert.equal(last.result.distance.toFixed(2), '54.59');
  assert.equal(last.result.scoringDistance, 54.5);
  // Expected byte stream comes from four independent DOS runs (reference-jump.md).
  assert.equal(hash.digest('hex'), '9583d10adc42e6fe167cbb904b147083c65804e95810693261deff035662f9df');
  t.diagnostic('All 5,808 packed trajectory and result fields match the DOS digest.');
});

test('holding at the gate lets the original countdown expire', () => {
  let jump = createFinlandJump(decodeReplay(bytes).wind);
  while (!jump.finished && jump.tick < 1200) jump = stepFinlandJump(jump);
  assert.equal(jump.tick, 1085);
  assert.deepEqual(jump.result, { disqualified: true, distance: 0, scoringDistance: 0, total: -129 });
  assert.equal(jump.motion.x, 10);
});
