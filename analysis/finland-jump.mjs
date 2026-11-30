import { finlandK105 } from './finland-k105.mjs';
import { decodeReplay } from './replay.mjs';
import { createSkiJump as create, stepSkiJump as step } from './ski-jump.mjs';

export function createSkiJump(wind, course = finlandK105) {
  return create(wind, course);
}

export function stepSkiJump(previous, controls, recordReplay) {
  return step(previous, controls, recordReplay, previous.course ?? finlandK105);
}

export { createSkiJump as createFinlandJump, stepSkiJump as stepFinlandJump };

// The simulation determines the contact independently of the recording's distance.
export function* playFinlandReplay(bytes) {
  const replay = decodeReplay(bytes);
  if (replay.hillId !== 1) throw new RangeError('Expected a Finland K105 replay');
  let jump = createSkiJump(replay.wind);
  while (!jump.finished) {
    jump = stepSkiJump(jump, replay.inputAt(jump.tick + 1));
    yield jump;
  }
}
