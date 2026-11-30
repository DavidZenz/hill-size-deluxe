import { createFinlandJump, stepFinlandJump } from './finland-jump.mjs';
import { comparePracticeRollout } from './finland-live-compare.mjs';
import { differingFields } from './takeoff-sweep-compare.mjs';

export function compareLandingTiming(name, rows) {
  const full = comparePracticeRollout(name, rows);
  const initial = rows[0];
  let state = createFinlandJump({
    x: initial.wind_x, y: initial.wind_y, variation: initial.wind_scale,
    speed: initial.wind_magnitude, angle: initial.wind_angle, seed: initial.rng,
  });

  for (const row of rows) {
    state = stepFinlandJump(state, { left: row.left, right: row.right, motionY: row.motion_y });
    // The in-memory default is side 1. The solver uses 0 for unprepared flight.
    const side = state.landingSide || 1;
    const expected = { landing_side: side, trailing_side: 3 - side };
    if (state.phase === 8 || state.phase === 9) {
      const { posture, stanceTarget, secondStanceTarget } = state.animation;
      Object.assign(expected, {
        p52c8: posture.firstBend, p52f4: posture.secondBend,
        p5338: posture.firstBendTarget, p535c: posture.secondBendTarget,
        p5380: posture.bendRate, p53a4: posture.bendRate,
        torso_pitch: posture.torso, torso_target: posture.torsoTarget, torso_rate: posture.torsoRate,
        p5320: stanceTarget, p5328: secondStanceTarget,
      });
    }
    const fields = differingFields(expected, row);
    if (fields.length && row.tick <= (full.firstDifference?.tick ?? Infinity)) {
      return { ...full, status: 'diverged', stage: 'landing preparation', firstDifference: { tick: row.tick, fields } };
    }
    if (state.finished) break;
  }
  return full;
}
