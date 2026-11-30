import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { finlandK105 } from '../analysis/finland-k105.mjs';
import { decodeWind, encodeWind } from '../analysis/wind.mjs';
import { defaultHill } from './hills.mjs';
import { createLiveJumpInput } from './live-jump-input.mjs';
import { createCupRun, createRun, readReplay, replayInput } from './simulation.mjs';

const fixture = JSON.parse(gunzipSync(readFileSync(new URL('../analysis/fixtures/finland-k105-cup-timeouts-dos.json.gz', import.meta.url))));
const hill = { ...defaultHill, geometry: finlandK105 };
const tickEnd = tick => 1000 * tick / 70;

function weather(row) {
  return [row.wind0, row.wind1, row.wind2, row.wind3, row.wind4];
}

function clockTime(seed) {
  return new Date(2026, 10, 30, (seed >>> 8) & 255, seed & 255, seed >>> 24, ((seed >>> 16) & 255) * 10);
}

for (const { name, first, accepted, nextGate, dispatch, rows } of fixture.runs) {
  test(`cup timeout matches the DOS ${name} trace and passes the same wind to the next jumper`, () => {
    const run = createCupRun(hill, { wind: decodeWind(weather(first)) }, clockTime(first.seed));
    const observations = rows.map(row => Object.fromEntries(fixture.columns.map((key, index) => [key, row[index]])));
    const input = createLiveJumpInput();
    const press = observations.find(row => row.right)?.tick;
    if (press !== undefined) input.recordButton(tickEnd(press - 1) - 0.1, 2, true);
    const movement = dispatch.find(event => event.action === 'motion');
    if (movement) input.recordMove(tickEnd(movement.at), 7, -2);
    if (accepted.key) {
      const early = observations.find(row => row.key && row.tick < 1116);
      assert.ok(early);
      input.confirm(tickEnd(early.tick - 1) - 0.1);
      input.confirm(tickEnd(accepted.tick - 1) - 0.1);
    }
    let compared = 0;
    input.advanceTo(tickEnd(accepted.tick + 5), (frame, steering, confirm) => {
      const advancing = run.step(frame, steering, confirm);
      const native = observations[compared];
      if (run.state.tick === native?.tick) {
        assert.deepEqual(encodeWind(run.state.wind), weather(native), `wind at tick ${native.tick}`);
        assert.equal(run.state.wind.seed, native.seed, `RNG at tick ${native.tick}`);
        assert.equal(run.result?.total ?? 0, native.score);
        assert.equal(Boolean(run.result), Boolean(native.result));
        assert.equal(run.state.phase, 1);
        assert.equal(run.state.motion.speed, native.velocity);
        if (native.result) assert.equal(native.lastJudge, 1055);
        compared++;
      }
      assert.equal(advancing, run.state.tick < accepted.tick);
      return advancing;
    });
    assert.equal(compared, observations.length);
    assert.equal(run.state.tick, accepted.tick);
    assert.equal(run.phase, 'finished');
    if (nextGate) {
      const next = createCupRun(hill, { wind: run.state.wind }, clockTime(nextGate.seed));
      next.step();
      assert.deepEqual(encodeWind(next.state.wind), weather(nextGate));
      assert.equal(next.state.wind.seed, nextGate.seed);
    }
  });
}

test('a long wait keeps the full input timeline in the replay without adding idle frames', () => {
  const run = createCupRun(defaultHill, {}, new Date(2026, 10, 30, 12, 0, 5, 10));
  const input = createLiveJumpInput();
  input.confirm(tickEnd(1098));
  input.recordMove(tickEnd(1290), 8, -3);
  input.recordButton(tickEnd(1400), 2, true);
  input.recordButton(tickEnd(1400), 2, false);
  input.confirm(tickEnd(13_000));
  input.advanceTo(tickEnd(12_999), run.step);
  assert.equal(run.phase, 'gate-timeout');
  assert.equal(run.state.tick, 13_000);
  input.advanceTo(tickEnd(14_000), run.step);
  assert.equal(run.phase, 'finished');
  const json = run.exportReplay();
  const saved = JSON.parse(json);
  assert.equal(saved.input.frames.length, 1084);
  assert.deepEqual(saved.timeout.frames.map(({ tick }) => tick), [1098, 1290, 1400, 13_000]);
  assert.equal(saved.timeout.through, 13_000);
  const replay = readReplay(json);
  const playback = createRun(replay.hill, replay.seed, { automaticGate: false, wind: replay.wind, waitForGateDismissal: true });
  let held = 0;
  for (let tick = 1; tick <= replay.timeout.through; tick++) {
    const frame = replayInput(replay, tick, held);
    held = frame.buttons;
    playback.step(frame, 0, frame.confirm);
  }
  assert.deepEqual(playback.state, run.state);
  assert.deepEqual(playback.result, run.result);
  assert.equal(playback.exportReplay(), json);
  saved.timeout.frames[0].tick = saved.timeout.through + 1;
  assert.throws(() => readReplay(JSON.stringify(saved)), /Invalid replay timeout/);
});
