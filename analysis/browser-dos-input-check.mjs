import { attachBrowserMouse, createFixedTickInput, decodeFixedTickReplay, tickHz } from './fixed-tick-input.mjs';
import { runFixedTickLoop } from './fixed-tick-loop.mjs';
import { createFinlandJump, stepFinlandJump } from './finland-jump.mjs';
import { advanceFinlandFlightStyle, evaluateFinlandJudging } from './finland-judging.mjs';
import { startFinlandRollout, stepFinlandRollout } from './finland-rollout.mjs';

async function readFixture(name) {
  const response = await fetch(new URL(`fixtures/${name}`, import.meta.url));
  if (!response.ok) throw new Error(`Could not read ${name}: ${response.status}`);
  if (name.endsWith('.csv')) return response.text();
  const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).json();
}

const unpack = (columns, values) => Object.fromEntries(columns.map((key, index) => [key, values[index]]));

async function readCases() {
  const [example, cleanRollout, judging, live] = await Promise.all([
    readFixture('finland-k105-example.csv'),
    readFixture('finland-k105-rollout-dos.json.gz'),
    readFixture('finland-k105-judging-dos.json.gz'),
    readFixture('finland-k105-live-rollout-dos.json.gz'),
  ]);
  const [header, ...lines] = example.trimEnd().split(/\r?\n/);
  const columns = header.split(',');
  const bundled = {
    name: 'bundled-clean',
    approach: lines.map(line => unpack(columns, line.split(',').map(Number))).filter(row => row.tick <= judging.clean.tick),
    rollout: cleanRollout.runs.clean.map((row, index) => ({
      ...unpack(cleanRollout.columns, row),
      ...unpack(cleanRollout.joints.clean.columns, cleanRollout.joints.clean.rows[index]),
    })),
    score: judging.clean.score,
  };
  const liveCases = [
    ['practice-left-first', live.rows.map(pair => pair[0])],
    ['practice-right-first', live.rows.map(pair => pair[1])],
    ['practice-right-first-alternate-wind', live.alternateRight],
  ].map(([name, samples]) => {
    const rows = samples.map(row => unpack(live.fields, row));
    const firstContact = rows.findIndex(row => row.p5299 > 0);
    const contact = rows[firstContact];
    const judges = (field) => [1, 2, 3, 4, 5].map(judge => contact[`${field}_${judge}`]);
    return {
      name, approach: rows.slice(0, firstContact + 1), rollout: rows.slice(firstContact),
      score: {
        flightDeduction: contact.p4c5a, marks: judges('judge_mark'), counted: judges('judge_counts'),
        lowJudge: contact.judge_low, highJudge: contact.judge_high, revealTicks: judges('judge_tick'),
        total: contact.p5236, postResultSeed: contact.rng,
      },
    };
  });
  return [bundled, ...liveCases];
}

function equal(actual, expected, label) {
  if (actual !== expected) throw new Error(`${label}: expected ${expected}, got ${actual}`);
}

// DOS samples start on simulation tick 2. The recorder's first frame drives
// that update. DOS supplies the button mask and vertical delta, so the event
// timestamps here are assigned to the middle of the corresponding tick.
function controlTimeline(rows) {
  const groups = [];
  let held = 0;
  for (const [index, { left = 0, right = 0, motion_y: dy = 0 }] of rows.entries()) {
    const events = [];
    const buttons = left | (right << 1);
    for (const [mask, button] of [[1, 0], [2, 2]]) {
      if ((buttons ^ held) & mask) events.push([buttons & mask ? 'mousedown' : 'mouseup', { button }]);
    }
    if (dy) events.push(['mousemove', { movementY: dy }]);
    if (events.length) groups.push({ offset: (index + 0.5) * 1000 / tickHz, events });
    held = buttons;
  }
  return { duration: 1000 * rows.length / tickHz, groups };
}

function dispatchMouse(target, events, timeStamp) {
  const MouseEvent = target.ownerDocument.defaultView.MouseEvent;
  for (const [type, init] of events) {
    const event = new MouseEvent(type, { bubbles: true, ...init });
    if (timeStamp !== undefined) Object.defineProperty(event, 'timeStamp', { value: timeStamp });
    target.dispatchEvent(event);
  }
}

function encodeControls(target, { duration, groups }, renderInterval) {
  const start = 250;
  const end = start + duration;
  const input = createFixedTickInput(start);
  const detach = attachBrowserMouse(target, input);
  let index = 0;
  function render(now) {
    while (index < groups.length && start + groups[index].offset <= now) {
      const { offset, events } = groups[index++];
      dispatchMouse(target, events, start + offset);
    }
    input.advanceTo(now);
  }

  try {
    for (let frame = 1; start + frame * renderInterval < end; frame++) render(start + frame * renderInterval);
    render(end);
    return input.exportReplay();
  } finally {
    detach();
  }
}

async function runWithBrowserClock(target, { duration, groups }, step) {
  const window = target.ownerDocument.defaultView;
  const start = window.performance.now() + 50;
  const controller = new AbortController();
  let renderedFrames = 0;
  const replay = runFixedTickLoop(target, {
    startTime: start, step, signal: controller.signal,
    render() { renderedFrames++; },
  });
  const timers = groups.map(({ offset, events }) => window.setTimeout(
    () => dispatchMouse(target, events), start + offset - window.performance.now(),
  ));
  timers.push(window.setTimeout(() => controller.abort(new Error('Browser clock did not reach rollout stop')),
    duration + 3000));
  try {
    return { json: await replay, renderedFrames };
  } finally {
    timers.forEach(timer => window.clearTimeout(timer));
  }
}

function checkMotion(state, expected, kind) {
  const { motion, animation, wind } = state;
  const fields = {
    tick: state.tick, phase: state.phase, x: motion.x, height: motion.height,
    vx: motion.velocityX, vy_down: motion.velocityDown, p525c: motion.speed,
    airborne: Number(motion.airborne), p4c84: motion.impulseX, p4c88: motion.impulseUp,
    pose: state.pose, angle1: animation.firstSurfaceAngle, angle2: animation.secondSurfaceAngle,
    body_scale: animation.bodyScale, p52b0: animation.animationParameter, p52aa: animation.template,
    p52ac: animation.elapsed, p52c0: animation.yaw, p52ec: animation.secondYaw,
    wind_x: wind.x, wind_y: wind.y, wind_magnitude: wind.speed, wind_angle: wind.angle, rng: wind.seed,
  };
  if (kind === 'rollout') Object.assign(fields, {
    release_pending: Number(motion.releasePending), torso_pitch: animation.torso.pitch,
    p52c8: animation.bends.firstBend, p52f4: animation.bends.secondBend, p52b8: animation.secondExtension,
    p4cb4: animation.impact.fallType, p4caa: animation.impact.penalty,
  });
  if (kind === 'contact') delete fields.rng; // DOS has already drawn the result's RNG on contact.
  for (const [field, actual] of Object.entries(fields)) {
    equal(actual, expected[field], `${kind}, tick ${expected.tick}, ${field}`);
  }
}

function createDosCheck({ name, approach, rollout, score: expectedScore }, inputs) {
  const start = approach[0];
  let jump = createFinlandJump({ x: start.wind_x, y: start.wind_y, variation: start.wind_scale,
    speed: start.wind_magnitude, angle: start.wind_angle, seed: start.rng });
  let flight = { cost: 0, airSeconds: 0, prepSeconds: 0 };
  let rolling;
  let score;
  let frames = 0;
  let nonzeroMouseFrames = 0;
  const contactIndex = approach.length - 1;

  function step({ tick, buttons, dy }) {
    const index = frames++;
    const expected = inputs[index];
    equal(tick + 1, expected.tick, `${name}, input tick`);
    equal(buttons, expected.left | (expected.right << 1), `${name}, buttons at tick ${expected.tick}`);
    equal(dy, expected.motion_y ?? 0, `${name}, vertical delta at tick ${expected.tick}`);
    if (dy) nonzeroMouseFrames++;

    if (index <= contactIndex) {
      const next = stepFinlandJump(jump, { left: Boolean(buttons & 1), right: Boolean(buttons & 2), motionY: dy });
      flight = advanceFinlandFlightStyle(flight, jump, next.motion);
      checkMotion(next, expected, index === contactIndex ? 'contact' : 'jump');
      jump = next;
      if (index < contactIndex) return true;
      const judged = verifyJudging(jump, flight, expectedScore, expected, name);
      score = judged.score;
      rolling = judged.state;
    } else {
      rolling = stepFinlandRollout(rolling);
    }

    checkMotion(rolling, rollout[index - contactIndex], 'rollout');
    const status = index === inputs.length - 1 ? 'stopped' : 'rolling';
    equal(rolling.status, status, `${name}, rollout status at tick ${expected.tick}`);
    return rolling.status !== 'stopped';
  }

  function summary() {
    equal(frames, inputs.length, `${name}, simulated frames`);
    return { name, frames, nonzeroMouseFrames, rolloutTicks: rollout.length,
      contact: jump.tick, stop: rolling.tick, distance: jump.result.distance, marks: score.marks, points: score.total };
  }

  return { step, summary };
}

function verifyReplay(json, jump, inputs) {
  const { frames } = decodeFixedTickReplay(json);
  equal(frames.length, inputs.length, `${jump.name}, input frames`);
  const check = createDosCheck(jump, inputs);
  for (const frame of frames) check.step(frame);
  return check.summary();
}

function verifyJudging(contact, flight, expectedScore, expectedContact, name) {
  equal(contact.result.distance, expectedContact.distance, `${name}, distance`);
  equal(contact.result.scoringDistance, expectedContact.scoring_distance, `${name}, scoring distance`);
  const score = evaluateFinlandJudging(contact, flight);
  for (const [field, expected] of Object.entries(expectedScore)) {
    equal(JSON.stringify(score[field]), JSON.stringify(expected), `${name}, judging ${field}`);
  }
  return { score, state: startFinlandRollout(contact, score.postResultSeed, { ...flight, cost: score.flightDeduction }) };
}

export async function verifyBrowserDosInputs(target, { browserClock = false } = {}) {
  const results = [];
  const cases = await readCases();
  const liveCase = browserClock === true ? cases[0].name : browserClock;
  if (liveCase && !cases.some(jump => jump.name === liveCase)) throw new RangeError(`Unknown browser clock case ${liveCase}`);
  for (const jump of cases) {
    // The bundled replay fixture has no controls during the outrun. Drive
    // those ticks with neutral input and still verify the observed motion.
    const inputs = [...jump.approach, ...jump.rollout.slice(1)];
    const timeline = controlTimeline(inputs);
    const at60Hz = encodeControls(target, timeline, 1000 / 60);
    equal(encodeControls(target, timeline, 1000 / 144), at60Hz, `${jump.name}, 144 Hz input replay`);
    equal(encodeControls(target, timeline, Infinity), at60Hz, `${jump.name}, stalled input replay`);
    results.push(verifyReplay(at60Hz, jump, inputs));

    if (liveCase === jump.name) {
      const check = createDosCheck(jump, inputs);
      const { json, renderedFrames } = await runWithBrowserClock(target, timeline, check.step);
      equal(json, at60Hz, `${jump.name}, browser-clock input replay`);
      const live = check.summary();
      const replay = verifyReplay(json, jump, inputs);
      equal(JSON.stringify(live), JSON.stringify(replay), `${jump.name}, replay of live result`);
      results.push({ ...live, name: `${jump.name}-browser-clock`, renderedFrames });
    }
  }
  return results;
}
