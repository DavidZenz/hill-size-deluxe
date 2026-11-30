import { advanceFinlandFlightStyle, evaluateFinlandJudging } from './finland-judging.mjs';
import { createSkiJump, stepSkiJump } from './finland-jump.mjs';
import { compareScore } from './finland-live-compare.mjs';
import { recordedApproachCourse } from './recorded-terrain.mjs';
import { decodeReplay } from './replay.mjs';
import { differingFields, jumpComparisonFields } from './takeoff-sweep-compare.mjs';

export function recordedJumpFields(jump) {
  const { animation, motion } = jump;
  const { posture } = animation;
  const side = jump.landingSide || 1;
  return {
    ...jumpComparisonFields(jump), release_pending: Number(motion.releasePending),
    landing_side: side, trailing_side: 3 - side,
    p5334: animation.firstPitchTarget, p5358: animation.secondPitchTarget,
    p537c: animation.firstPitchRate, p53a0: animation.secondPitchRate,
    p52b8: animation.secondExtension, p5320: animation.stanceTarget, p5328: animation.secondStanceTarget,
    p53c0: animation.stanceRate, p53c8: animation.stanceRate,
    p52c8: posture.firstBend, p52f4: posture.secondBend, p5338: posture.firstBendTarget,
    p535c: posture.secondBendTarget, p5380: posture.bendRate, p53a4: posture.bendRate,
    torso_pitch: posture.torso, torso_target: posture.torsoTarget, torso_rate: posture.torsoRate,
    p4cb4: animation.impact?.fallType ?? 0, p4caa: animation.impact?.penalty ?? 0,
    f5274: motion.bodyForce ?? 0, f5278: motion.firstForce ?? 0, f527c: motion.secondForce ?? 0,
    f5280: motion.upwardForce ?? 0, f5284: motion.dragForce ?? 0,
  };
}

// Feed the recorded terrain queries to the normal jump step. Input, motion,
// control, wind and animation then advance from the initial replay state.
export function compareRecordedJump(bytes, rows, distanceEvidence) {
  const replay = decodeReplay(bytes);
  const courseAt = row => recordedApproachCourse(row, rows[0].x, distanceEvidence);
  let jump = createSkiJump(replay.wind, courseAt(rows[0]));
  let flight = { cost: 0, airSeconds: 0, prepSeconds: 0 };
  let release = null;
  for (const row of rows) {
    if (row.tick !== jump.tick + 1) throw new Error(`Missing DOS jump sample at tick ${jump.tick + 1}`);
    const input = replay.inputAt(row.tick);
    const { left, right, motionY } = input;
    const next = stepSkiJump({ ...jump, course: courseAt(row) }, input);
    if (next.motion.airborne) release ??= row.tick;
    flight = advanceFinlandFlightStyle(flight, jump, next.motion);
    jump = next;
    const predicted = {
      ...recordedJumpFields(jump), left, right, motion_y: motionY,
      p4c5f: flight.airSeconds, p4c63: flight.prepSeconds,
    };
    let score;
    if (jump.motion.touchedGround) {
      score = evaluateFinlandJudging(jump, flight);
      delete predicted.rng; // The contact row contains the seed after judging.
    } else {
      predicted.p4c5a = flight.cost;
    }
    const differences = differingFields(predicted, row);
    if (score) differences.push(...compareScore(score, row));
    if (differences.length) return { firstDifference: { tick: row.tick, differences }, release };
    if (score) return { firstDifference: null, release, contact: row.tick, jump, score, flight };
  }
  throw new Error('Expected a completed first-contact sample');
}
