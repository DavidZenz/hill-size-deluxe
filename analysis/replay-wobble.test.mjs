import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { defaultHill, hills } from '../web/hills.mjs';
import { createPracticeRun, createRun, readReplay, replayInput } from '../web/simulation.mjs';
import { finlandK105 } from './finland-k105.mjs';
import { advanceFlightStyle } from './jump-judging.mjs';
import { decodeReplay } from './replay.mjs';

const { source, columns, series, transitions } = JSON.parse(gunzipSync(readFileSync(
  new URL('./fixtures/replay-wobble-dos.json.gz', import.meta.url),
)));
const bytes = readFileSync(new URL('../EXAMPLE.RPL', import.meta.url));
assert.equal(createHash('sha256').update(bytes).digest('hex'), source['EXAMPLE.RPL']);
const replay = decodeReplay(bytes);
const hill = { ...defaultHill, geometry: finlandK105 };
const skiPair = ({ wobble3, wobble4 }) => [wobble3, wobble4];
const rowObject = row => Object.fromEntries(columns.map((field, index) => [field, row[index]]));

for (const { name, replays, checkpoints, style } of series) {
  test(`Finland K105 continues the ski wobble after the ${name} DOS replay`, () => {
    let skiWobble = [0, 0];
    for (const [index, recording] of replays.entries()) {
      const first = rowObject(recording[0]);
      assert.deepEqual(skiPair(first), skiWobble);
      assert.equal(first.weatherSeed, replay.wind.seed);
      const run = createRun(hill, replay.wind.seed, { automaticGate: false, wind: replay.wind, skiWobble });
      const states = [];
      const styleByTick = new Map(style?.[index].map(([tick, ...values]) => [tick, values]));
      let flight = { cost: 0, airSeconds: 0, prepSeconds: 0 };
      for (const sample of recording) {
        const row = rowObject(sample);
        assert.equal(row.tick, run.state.tick + 1);
        const { left, right, motionY } = replay.inputAt(row.tick);
        run.step({ buttons: left | (right << 1), dx: 0, dy: motionY, buttonChanges: [] });
        const { phase, motion, animation, wobble, wind, landingOffset, gateSeconds } = run.state;
        const predicted = {
          phase, x: motion.x, height: motion.height, vx: motion.velocityX, vy: motion.velocityDown, speed: motion.speed,
          airborne: +motion.airborne, result: +Boolean(run.result), weatherSeed: wind.seed,
          wobble1: wobble[0], wobble2: wobble[1], wobble3: wobble[2], wobble4: wobble[3],
          ski1: animation.firstSurfaceAngle, ski2: animation.secondSurfaceAngle, offset: landingOffset,
          ...(run.result ? { distance: run.result.distance, score: run.result.total, fall: animation.impact.fallType }
            : { gate: gateSeconds }),
        };
        for (const [field, value] of Object.entries(predicted)) {
          assert.equal(value, row[field], `${field} on replay ${index + 1}, tick ${row.tick}`);
        }
        flight = run.state.flightStyle ?? advanceFlightStyle(flight, run.previous, motion);
        const observedStyle = styleByTick.get(row.tick);
        if (observedStyle) {
          assert.deepEqual([flight.cost, flight.airSeconds, flight.prepSeconds], observedStyle,
            `style on replay ${index + 1}, tick ${row.tick}`);
        }
        states.push(run.state);
      }

      const exported = readReplay(run.exportReplay());
      assert.deepEqual(exported.skiWobble ?? [0, 0], skiWobble);
      const playback = createRun(hill, exported.seed, {
        automaticGate: false, wind: exported.wind, skiWobble: exported.skiWobble,
      });
      let held = 0;
      for (const [offset, expected] of states.entries()) {
        const input = replayInput(exported, offset + 1, held);
        held = input.buttons;
        playback.step(input);
        assert.deepEqual(playback.state, expected);
      }
      skiWobble = run.state.wobble.slice(2);
      const exit = checkpoints.find(entry => entry.name === `exited-${index + 1}`);
      assert.equal(exit.tick, run.state.tick);
      assert.deepEqual(skiPair(exit), skiWobble);
      assert.ok(skiWobble[0] > 0);
    }
  });
}

test('DOS carries ski wobble from an interrupted replay into Practice on another hill', () => {
  const { checkpoints } = transitions.find(transition => transition.name === 'to-practice');
  const exit = checkpoints.find(entry => entry.name === 'exited-1');
  const nextGate = checkpoints.find(entry => entry.name === 'practice-gate');
  assert.equal(exit.airborne, 1);
  assert.equal(nextGate.k, 170);
  assert.deepEqual(skiPair(nextGate), skiPair(exit));
  const practice = createPracticeRun(defaultHill, { skiWobble: skiPair(exit) });
  practice.step();
  assert.equal(practice.state.tick, nextGate.tick);
  assert.deepEqual(practice.state.wobble, [0, 0, ...skiPair(nextGate)]);
});

test('Replay Studio processes the Escape tick before handing ski wobble to Practice', () => {
  const { columns: fields, frames, key, replaySha256, runs } = JSON.parse(gunzipSync(readFileSync(
    new URL('./fixtures/dos-replay-escape.json.gz', import.meta.url),
  )));
  assert.equal(createHash('sha256').update(bytes).digest('hex'), replaySha256);
  assert.equal(runs.length, 2);
  assert.deepEqual(runs.map(run => run.cycles), [45_000, 40_000]);
  assert.equal(frames.length, key.tick - 1);
  const run = createRun(hill, replay.wind.seed, { automaticGate: false, wind: replay.wind });
  let flightStyle = { cost: 0, airSeconds: 0, prepSeconds: 0 };
  for (const frame of frames) {
    const row = Object.fromEntries(fields.map((field, index) => [field, frame[index]]));
    const { left, right, motionY } = replay.inputAt(row.tick);
    run.step({ buttons: left | (right << 1), dx: 0, dy: motionY, buttonChanges: [] });
    const { tick, phase, motion, wind, wobble, animation } = run.state;
    flightStyle = advanceFlightStyle(flightStyle, run.previous, motion);
    assert.deepEqual([tick, phase, motion.x, motion.height, motion.velocityX, motion.velocityDown, motion.speed,
      Number(motion.airborne), wind.seed, ...wobble, animation.firstSurfaceAngle, animation.secondSurfaceAngle,
      flightStyle.cost, flightStyle.airSeconds, flightStyle.prepSeconds],
    [row.tick, row.phase, row.x, row.height, row.vx, row.vy, row.speed, row.airborne, row.weatherSeed,
      row.wobble1, row.wobble2, row.wobble3, row.wobble4, row.ski1, row.ski2, row.style, row.airTime, row.landingTime],
    `DOS draw on tick ${row.tick}`);
  }
  const exitPair = run.state.wobble.slice(2);
  for (const { stopped, afterWait } of runs) {
    assert.deepEqual([stopped.tick, stopped.phase, stopped.replaying, stopped.exit], [key.tick, 7, 0, 1]);
    assert.deepEqual(afterWait, stopped);
    assert.deepEqual(skiPair(stopped), exitPair);
  }
  const { practice: nextGate } = runs[1];
  assert.equal(nextGate.k, 170);
  const practice = createPracticeRun(hills.find(candidate => candidate.kPoint === nextGate.k), { skiWobble: exitPair });
  practice.step();
  assert.deepEqual([practice.state.tick, ...practice.state.wobble],
    [nextGate.tick, nextGate.wobble1, nextGate.wobble2, nextGate.wobble3, nextGate.wobble4]);
});
