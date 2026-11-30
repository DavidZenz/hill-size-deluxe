import { createSkiJump, stepSkiJump } from './finland-jump.mjs';
import { decodeFixedTickReplay } from './fixed-tick-input.mjs';
import { decodeReplay, encodeDosReplayFromFixedTicks } from './replay.mjs';

function firstStateDifference(live, playback) {
  return Object.keys(live).find(field => field !== 'course'
    && JSON.stringify(live[field]) !== JSON.stringify(playback[field]));
}

// The native writer records controls when the jump controller consumes them.
// Re-run the compact recording before returning an export with exact parity.
// A per-tick course provider lets the verifier use recorded terrain queries.
export function encodeDosPracticeReplay(json, initial, course) {
  if (initial.hillId !== 1 && !course) throw new RangeError('A course is required for this replay hill');
  const input = decodeFixedTickReplay(json);
  const perTick = typeof course === 'function';
  const courseAt = tick => {
    const observed = perTick ? course(tick) : course;
    if (perTick && !observed) throw new RangeError(`Missing course at DOS tick ${tick}`);
    return observed;
  };
  const start = createSkiJump(initial.wind, courseAt(2));
  const frames = input.frames.map(({ tick }) => ({ tick, dx: 0, dy: 0, buttons: 0, buttonChanges: [] }));
  const first = new Map();
  function record(event, tick, value) {
    const frame = frames[tick - 2];
    const seen = first.has(event);
    if (!seen) first.set(event, tick);
    switch (event) {
      case 'start': frame.buttons |= 1; break;
      case 'takeoffButtons': frame.buttons |= value === 2 ? 3 : value; break;
      case 'motion': frame.dy = value; break;
      case 'landingLeft': if (!seen) frame.buttons |= 1; break;
      case 'landingRight': if (!seen) frame.buttons |= 2; break;
    }
  }

  const states = [];
  let live = start;
  for (const { buttons, dy } of input.frames) {
    if (perTick && live !== start) live = { ...live, course: courseAt(live.tick + 1) };
    live = stepSkiJump(live, { left: Boolean(buttons & 1), right: Boolean(buttons & 2), motionY: dy }, record);
    states.push(live);
    if (live.finished) break;
  }
  if (!live.finished) throw new RangeError('Expected a complete practice jump');
  let held = 0;
  for (const frame of frames) {
    if (frame.buttons !== held) frame.buttonChanges.push(frame.buttons);
    held = frame.buttons;
  }
  const bytes = encodeDosReplayFromFixedTicks(JSON.stringify({ ...input, frames }), {
    ...initial, takeoffTick: first.get('takeoff') ?? 0, distanceText: live.result.distance.toFixed(2),
    motionWindow: [first.get('motion') ?? 0, live.motion.touchedGround ? live.tick : 0],
  });
  const replay = decodeReplay(bytes);
  let playback = start;
  for (const live of states) {
    playback = stepSkiJump({ ...playback, course: live.course }, replay.inputAt(live.tick));
    const field = firstStateDifference(live, playback);
    if (field) throw new RangeError(`DOS replay changes ${field} at tick ${live.tick}`);
  }
  return bytes;
}
