import { createSkiJump, stepSkiJump } from './finland-jump.mjs';
import { differingFields, jumpComparisonFields } from './takeoff-sweep-compare.mjs';

export function compareGateTiming(rows, { endTick, transitions, holdMenuButton = false }) {
  if (rows.length !== endTick - 1) throw new Error(`Expected continuous DOS gate samples through tick ${endTick}`);
  const initial = rows[0];
  let jump = createSkiJump({ x: initial.wind_x, y: initial.wind_y,
    variation: initial.wind_scale, speed: initial.wind_magnitude, angle: initial.wind_angle, seed: initial.rng });
  const held = [holdMenuButton, false];
  let event = 0;
  let latched = holdMenuButton;
  for (const [index, row] of rows.entries()) {
    if (row.tick !== index + 2) throw new Error(`Missing DOS gate sample at tick ${index + 2}`);
    while (transitions[event]?.[0] === row.tick) {
      const [, button, down] = transitions[event++];
      held[button] = down;
    }
    latched &&= held.some(Boolean);
    const left = Number(!latched && held[0]);
    const right = Number(!latched && held[1]);
    jump = stepSkiJump(jump, { left, right });
    const expected = {
      ...jumpComparisonFields(jump), left, right, motion_y: 0, result_latch: Number(jump.finished),
      p5236: jump.result?.total ?? 0,
    };
    if (holdMenuButton) expected.mouse_latch = Number(latched);
    const fields = differingFields(expected, row);
    if (fields.length) return { tick: row.tick, fields };
  }
  return null;
}
