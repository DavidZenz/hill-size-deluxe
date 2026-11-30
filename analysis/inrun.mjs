import { finlandK105 } from './finland-k105.mjs';
import { createSkiMotion, stepSkiMotion } from './ski-motion.mjs';

export function createFinlandMotion(course = finlandK105) {
  return createSkiMotion(course);
}

export function stepFinlandMotion(state, course = finlandK105) {
  return stepSkiMotion(state, course);
}
