import { rolloutFields, rolloutStyleFields } from './finland-live-compare.mjs';
import { startFinlandRollout, stepFinlandRollout } from './finland-rollout.mjs';
import { recordedMotionState, recordedWindState } from './recorded-motion.mjs';
import { recordedRolloutCourse } from './recorded-terrain.mjs';
import { differingFields } from './takeoff-sweep-compare.mjs';

export function startRecordedRollout(row) {
  if (!Number.isInteger(row.landing_side)) {
    throw new Error('Expected contact with a recorded landing side');
  }
  return startFinlandRollout({
    tick: row.tick, phase: row.phase, pose: row.pose, wind: recordedWindState(row),
    motion: { ...recordedMotionState(row), touchedGround: true },
    course: { takeoffX: row.p457e }, landingOffset: row.p4c8e, landingSide: row.landing_side,
    result: { distance: row.distance, scoringDistance: row.scoring_distance },
    animation: {
      phase: row.phase, template: row.p52aa, elapsed: row.p52ac, bodyScale: row.body_scale,
      firstSurfaceAngle: row.angle1, secondSurfaceAngle: row.angle2,
      firstPitchTarget: row.p5334, secondPitchTarget: row.p5358,
      firstPitchRate: row.p537c, secondPitchRate: row.p53a0,
      yaw: row.p52c0, secondYaw: row.p52ec, firstYawTarget: row.p5330, secondYawTarget: row.p5354,
      firstYawRate: row.p5378, secondYawRate: row.p539c,
      animationParameter: row.p52b0, secondExtension: row.p52b8,
      stanceTarget: row.p5320, secondStanceTarget: row.p5328, stanceRate: row.p53c0, secondStanceRate: row.p53c8,
      posture: {
        firstBend: row.p52c8, secondBend: row.p52f4, firstBendTarget: row.p5338, secondBendTarget: row.p535c,
        bendRate: row.p5380, torso: row.torso_pitch, torsoTarget: row.torso_target, torsoRate: row.torso_rate,
      },
      impact: { fallType: row.p4cb4, penalty: row.p4caa },
    },
  }, row.rng);
}

// Only terrain and the recorded contact initialization come from DOS. Later
// ticks carry their own motion, joints, pending impulses, wind and RNG seed.
export function compareRecordedRollout(rows, state = startRecordedRollout(rows[0])) {
  let previous;
  const rebounds = { first: null, immediate: [], delayed: [] };
  const templateChanges = [];
  for (const row of rows) {
    if (previous) {
      if (row.tick !== previous.tick + 1) throw new Error(`Missing DOS rollout sample at tick ${previous.tick + 1}`);
      const { animation, course, phase } = state;
      const recordedCourse = recordedRolloutCourse(row, course.takeoffX);
      state = stepFinlandRollout({ ...state, course: recordedCourse });
      if (state.animation.template !== animation.template) {
        templateChanges.push({ tick: state.tick, template: state.animation.template });
      }
      if (state.motion.releasePending) {
        if (phase === 11) rebounds.first = state.tick;
        else rebounds[state.motion.touchedGround ? 'immediate' : 'delayed'].push(state.tick);
      }
    }
    const predicted = { ...rolloutFields(state), ...rolloutStyleFields(state) };
    delete predicted.surface_angle;
    const differences = differingFields(predicted, {
      ...row, contact: Number(!previous || (previous.airborne === 1 && row.airborne === 0)),
      stopped: Number(row.result_latch === 1 && !row.airborne && row.p525c <= 0.01),
    });
    if (differences.length) return { firstDifference: { tick: row.tick, differences }, rebounds, templateChanges };
    previous = row;
  }
  const stopTick = state.status === 'stopped' ? state.tick : null;
  return { firstDifference: null, rebounds, templateChanges, stopTick };
}
