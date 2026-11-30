import assert from 'node:assert/strict';
import test from 'node:test';
import { createSkiJump, stepSkiJump } from './finland-jump.mjs';
import { advanceFinlandFlightStyle, evaluateFinlandJudging } from './finland-judging.mjs';
import { startFinlandRollout, stepFinlandRollout } from './finland-rollout.mjs';
import { createHillGeometry } from './hill-geometry.mjs';

test('an independent hill profile drives the gate, takeoff, contact and outrun', () => {
  const course = createHillGeometry({
    startX: -6, takeoffX: 30, kPoint: 45,
    inrunHeight: x => 76 - 0.75 * (x + 6),
    inrunSlope: () => -0.75,
    landingHeight: x => 39 - 0.32 * Math.min(50, x - 30),
    landingSlope: x => x < 80 ? -0.32 : 0,
  });
  const single = Math.fround;
  assert.equal(course.inrunHeight(30), 49);
  assert.equal(course.surfaceHeight(30), 39);
  assert.equal(course.surfaceSlope(30), -0.75);

  const wind = { x: 0, y: 0, speed: 0, angle: 0, variation: 0, seed: 33 };
  let jump = createSkiJump(wind, course);
  assert.equal(jump.motion.x, -6);
  assert.equal(jump.motion.height, 76);
  assert.equal(jump.motion.surfaceAngle, single(Math.atan(-0.75)));
  let flight = { cost: 0, airSeconds: 0, prepSeconds: 0 };
  let takeoffTick;
  let releaseX;
  while (!jump.finished && jump.tick < 1500) {
    const tick = jump.tick + 1;
    if (jump.phase === 3 && jump.motion.x >= course.takeoffX - 4) takeoffTick ??= tick;
    const takingOff = takeoffTick !== undefined && tick < takeoffTick + 12;
    const next = stepSkiJump(jump, { left: tick === 65 || takingOff, right: takingOff });
    flight = advanceFinlandFlightStyle(flight, jump, next.motion);
    jump = next;
    if (jump.motion.airborne) releaseX ??= jump.motion.x;
  }
  assert.ok(releaseX > 29 && releaseX < 30);
  assert.ok(jump.finished && jump.motion.touchedGround);
  const { x, height } = jump.motion;
  assert.ok(x > 30 && x < 80);
  assert.equal(height, single(39 - 0.32 * (x - 30)));
  const arcLength = (single(x - jump.landingOffset) - 30) * Math.hypot(1, 0.32);
  assert.equal(jump.result.distance, single(Math.trunc(arcLength * 100) / 100));

  const score = evaluateFinlandJudging(jump, flight);
  let points = single(60 + (jump.result.scoringDistance - 45) * 2);
  for (const [index, mark] of score.marks.entries()) {
    if (score.counted[index]) points = single(points + mark);
  }
  assert.equal(score.total, single(Math.trunc(points * 10) / 10));

  let rollout = startFinlandRollout(jump, score.postResultSeed);
  while (rollout.status === 'rolling' && rollout.tick < 2000) rollout = stepFinlandRollout(rollout);
  assert.equal(rollout.status, 'stopped');
  assert.ok(rollout.motion.x > 80);
  assert.equal(rollout.motion.height, 23);
  assert.equal(rollout.motion.surfaceAngle, 0);
  assert.ok(rollout.motion.speed <= 0.01);
});
