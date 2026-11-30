import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { finlandK105 } from '../analysis/finland-k105.mjs';
import { tickHz } from '../analysis/fixed-tick-input.mjs';
import { GameRandom } from '../analysis/game-random.mjs';
import { differingFields, jumpComparisonFields } from '../analysis/takeoff-sweep-compare.mjs';
import { drawInitialWind, encodeWind } from '../analysis/wind.mjs';
import { defaultHill, hills } from './hills.mjs';
import { createLiveJumpInput } from './live-jump-input.mjs';
import { createPracticeRun, createRun, readReplay } from './simulation.mjs';

const fixture = name => JSON.parse(gunzipSync(readFileSync(new URL(`../analysis/fixtures/${name}.json.gz`, import.meta.url))));
const finland = { ...defaultHill, geometry: finlandK105 };
const tickTime = tick => 1000 * (tick - 1) / tickHz;

function localTime(seed) {
  return new Date(2026, 10, 30, seed >>> 8 & 255, seed & 255, seed >>> 24, (seed >>> 16 & 255) * 10);
}

test('live Practice resets the gate and initializes native weather even on the same hill', () => {
  const { attempts } = fixture('dos-practice-starts');
  assert.deepEqual(attempts.map(attempt => attempt.hill), [105, 105, 170]);
  let previousWind;
  for (const { hill, weatherSeed, afterWeather, wind, jumpSeed, gate, timeout, dismissal, nextMenu } of attempts) {
    const random = new GameRandom(weatherSeed);
    assert.deepEqual(encodeWind(drawInitialWind(random)), wind);
    assert.equal(random.seed, afterWeather);
    const clock = [weatherSeed, jumpSeed];
    const course = hill === 105 ? finland : hills.find(candidate => candidate.kPoint === hill);
    const run = createPracticeRun(course, { clock: () => localTime(clock.shift()) });
    assert.deepEqual(clock, []);
    assert.notDeepEqual(encodeWind(run.state.wind), previousWind);
    assert.deepEqual(encodeWind(run.state.wind), wind);
    assert.equal(run.state.wind.seed, jumpSeed);
    for (const [tick, phase, seed, ...observedWind] of gate) {
      for (let update = run.state.tick; update < tick; update++) run.step();
      assert.equal(run.state.tick, tick);
      assert.deepEqual([run.state.phase, run.state.wind.seed, ...encodeWind(run.state.wind)],
        [phase, seed, ...observedWind], `K${hill} on DOS tick ${tick}`);
    }
    assert.equal(run.phase, 'ready');
    if (!timeout) continue;
    for (let update = run.state.tick; update < timeout.tick; update++) run.step();
    assert.equal(run.state.tick, timeout.tick);
    assert.equal(run.phase, 'gate-timeout');
    assert.equal(run.result.total, timeout.total);
    assert.equal(run.state.wind.seed, timeout.seed);
    assert.deepEqual(encodeWind(run.state.wind), timeout.wind);
    const right = { buttons: 2, dx: 0, dy: 0, buttonChanges: [2] };
    for (let update = run.state.tick; update < dismissal.tick; update++) run.step(right);
    assert.equal(run.state.tick, dismissal.tick);
    assert.equal(run.phase, 'finished');
    assert.equal(run.state.wind.seed, dismissal.seed);
    assert.deepEqual(encodeWind(run.state.wind), dismissal.wind);
    assert.equal(nextMenu, 'a16f88561ab2');
    previousWind = dismissal.wind;
  }
});

test('Practice samples the jump clock independently and stores both initial conditions in the replay', () => {
  const [weather, attempt] = fixture('dos-practice-starts').attempts;
  const clock = [localTime(weather.weatherSeed), localTime(attempt.jumpSeed)];
  const run = createPracticeRun(defaultHill, { clock: () => clock.shift() });
  run.step();
  const replay = readReplay(run.exportReplay());
  assert.deepEqual(encodeWind(replay.wind), weather.wind);
  assert.equal(replay.seed, attempt.jumpSeed);
});

test('the live sampler preserves held menu inputs and matches both archived DOS gate paths', () => {
  const { traces } = fixture('finland-k105-gate-dos');
  for (const name of ['menu-held', 'menu-two']) {
    const { plan, fields, rows } = traces[name];
    const samples = rows.map(row => Object.fromEntries(fields.map((field, index) => [field, row[index]])));
    const first = samples[0];
    const wind = { x: first.wind_x, y: first.wind_y, variation: first.wind_scale,
      speed: first.wind_magnitude, angle: first.wind_angle };
    const options = { automaticGate: false, wind, entryButtons: 1 };
    const run = createRun(finland, first.rng, options);
    const input = createLiveJumpInput(options.entryButtons);
    for (const [tick, button, down] of plan.transitions) input.recordButton(tickTime(tick) - 0.01, button + 1, down);
    let pushedOff;
    for (const observed of samples) {
      input.advanceTo(tickTime(observed.tick), run.step);
      const differences = differingFields(jumpComparisonFields(run.state), observed);
      assert.deepEqual(differences, [], `${name} on DOS tick ${observed.tick}`);
      if (run.state.phase === 2) pushedOff ??= run.state.tick;
    }
    assert.equal(pushedOff, 100);
    const replay = readReplay(run.exportReplay());
    assert.equal(replay.entryButtons, 1);
    assert.deepEqual(replay.frames[0].buttonChanges, [1]);
    assert.equal(replay.frames[64 - 1].buttons, name === 'menu-two' ? 3 : 1);
    const playback = createRun(finland, replay.seed, { ...options, entryButtons: replay.entryButtons });
    for (const frame of replay.frames) playback.step(frame);
    assert.deepEqual(playback.state, run.state);
  }
});

test('releasing and re-pressing within one tick does not clear the gate latch', () => {
  const run = createPracticeRun(defaultHill, { entryButtons: 1 });
  const input = createLiveJumpInput(1);
  input.recordButton(tickTime(65) - 2, 1, false);
  input.recordButton(tickTime(65) - 1, 1, true);
  input.advanceTo(tickTime(65), run.step);
  assert.equal(run.phase, 'ready');
  input.recordButton(tickTime(66) - 1, 1, false);
  input.recordButton(tickTime(67) - 1, 1, true);
  input.advanceTo(tickTime(67), run.step);
  assert.equal(run.phase, 'inrun');
  const replay = readReplay(run.exportReplay());
  assert.deepEqual(replay.frames[64 - 1].buttonChanges, [0, 1]);
});
