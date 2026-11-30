import { finlandK105 } from './finland-k105.mjs';
import { evaluateJumpJudging } from './jump-judging.mjs';

export { distancePoints, advanceFlightStyle as advanceFinlandFlightStyle } from './jump-judging.mjs';

export function evaluateFinlandJudging(contact, flight) {
  return evaluateJumpJudging(contact, flight, contact.course ?? finlandK105);
}
