import { createFixedTickInput, tickHz } from '../analysis/fixed-tick-input.mjs';

export function createLiveJumpInput() {
  const input = createFixedTickInput(0);
  const pitch = createFixedTickInput(0);

  function advanceTo(now, step) {
    input.advanceTo(now, frame => {
      // Sample steering only for ticks the simulation actually consumes.
      const [steering] = pitch.advanceTo(1000 * frame.tick / tickHz);
      const down = Number(Boolean(steering.buttons & 2));
      const up = Number(Boolean(steering.buttons & 1));
      return step(frame, down - up);
    });
  }

  return {
    recordButton: input.recordButton,
    recordMove: input.recordMove,
    recordPitch: pitch.recordButton,
    releasePitch: pitch.releaseButtons,
    advanceTo,
  };
}
