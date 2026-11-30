import { createFixedTickInput, tickHz } from '../analysis/fixed-tick-input.mjs';

export function createLiveJumpInput(entryButtons = 0) {
  const input = createFixedTickInput(0, { retainFrames: false });
  const pitch = createFixedTickInput(0, { retainFrames: false });
  for (const mask of [1, 2]) {
    if (entryButtons & mask) input.recordButton(0, mask, true);
  }
  let confirmations = [];
  let rearm = false;

  function advanceTo(now, step) {
    input.advanceTo(now, frame => {
      // Sample steering only for ticks the simulation actually consumes.
      const boundary = 1000 * frame.tick / tickHz;
      const [steering] = pitch.advanceTo(boundary);
      const down = Number(Boolean(steering.buttons & 2));
      const up = Number(Boolean(steering.buttons & 1));
      const confirm = confirmations.some(time => time <= boundary);
      if (confirm) confirmations = confirmations.filter(time => time > boundary);
      const sampled = rearm ? { ...frame, rearm: true } : frame;
      rearm = false;
      return step(sampled, down - up, confirm);
    });
  }

  return {
    recordButton: input.recordButton,
    recordMove: input.recordMove,
    recordPitch: pitch.recordButton,
    confirm(time) { confirmations.push(time); },
    resume() { rearm = true; },
    releasePitch: pitch.releaseButtons,
    advanceTo,
  };
}
