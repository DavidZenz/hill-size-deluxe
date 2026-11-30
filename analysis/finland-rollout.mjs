import { finlandK105 } from './finland-k105.mjs';
import { startSkiRollout, stepSkiRollout } from './ski-rollout.mjs';

export function startFinlandRollout(contact, postResultSeed, flightStyle) {
  return startSkiRollout(contact, postResultSeed, flightStyle, contact.course ?? finlandK105);
}

export function stepFinlandRollout(previous) {
  return stepSkiRollout(previous, previous.course ?? finlandK105);
}
