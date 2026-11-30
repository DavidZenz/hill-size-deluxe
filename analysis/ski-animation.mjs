import { finlandK105 } from './finland-k105.mjs';
import { advanceJumpAnimation } from './jump-animation.mjs';

export {
  approach, groundedPitchTarget, groundedLandingTargets, airbornePitchTargets,
  createJumpAnimation as createFinlandAnimation,
} from './jump-animation.mjs';

export function advanceAnimation(previous, input) {
  return advanceJumpAnimation(previous, input, input.course ?? finlandK105);
}
