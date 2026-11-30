import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { finlandK105 } from '../analysis/finland-k105.mjs';
import { decodeWind, encodeWind } from '../analysis/wind.mjs';
import { defaultHill } from './hills.mjs';
import { createCupRun, createRun, readReplay, replayInput } from './simulation.mjs';

const fixture = new URL('../analysis/fixtures/finland-k105-practice-dismissal-dos.json.gz', import.meta.url);
const { columns, cases } = JSON.parse(gunzipSync(readFileSync(fixture)));
const hill = { ...defaultHill, geometry: finlandK105 };

for (const capture of cases) {
  test(`the live runner matches the DOS Practice ${capture.name} result endpoint`, () => {
    const rows = capture.frames.map(row => Object.fromEntries(columns.map((key, index) => [key, row[index]])));
    const first = rows[0];
    const wind = { x: first.wind_x, y: first.wind_y, variation: first.wind_scale,
      speed: first.wind_magnitude, angle: first.wind_angle };
    const run = createRun(hill, first.rng, { wind, automaticGate: false, dismissResults: true });
    const terminalPoll = capture.probe.dismissed?.state;
    const endpoint = terminalPoll?.tick ?? capture.verified.stop;
    let held = 0;
    for (const row of rows) {
      const { tick } = row;
      const poll = terminalPoll?.tick === tick ? terminalPoll : row;
      const buttons = Number(poll.left) + 2 * Number(poll.right);
      run.step({ buttons, dx: 0, dy: row.motion_y, buttonChanges: buttons === held ? [] : [buttons] });
      held = buttons;
      assert.equal(run.state.tick, tick);
      if (!row.result_latch) continue;
      const actual = run.state;
      assert.deepEqual([actual.motion.x, actual.motion.height, actual.motion.speed, actual.motion.airborne],
        [row.x, row.height, row.p525c, Boolean(row.airborne)], `motion at tick ${tick}`);
      assert.deepEqual([actual.wind.x, actual.wind.y, actual.wind.speed, actual.wind.angle, actual.wind.seed],
        [row.wind_x, row.wind_y, row.wind_magnitude, row.wind_angle, row.rng], `weather at tick ${tick}`);
      assert.equal(run.phase === 'finished', tick === terminalPoll?.tick, `dismissal at tick ${tick}`);
      assert.equal(Math.max(...run.result.revealTicks), row.last_judge);
      assert.equal(run.result.total, capture.verified.points);
    }
    assert.equal(run.state.tick, endpoint);
    assert.deepEqual(run.result.marks, capture.verified.marks);

    if (terminalPoll) {
      const replay = readReplay(run.exportReplay());
      assert.equal(replay.dismissal.through, endpoint - 1);
      assert.equal(replay.frames.length, endpoint - 1);
      const physical = createRun(hill, replay.seed, { wind: replay.wind, automaticGate: false });
      let buttons = 0;
      while (physical.phase !== 'finished') {
        const input = replayInput(replay, physical.ticks + 1, buttons);
        buttons = input.buttons;
        physical.step(input);
      }
      assert.deepEqual(physical.result, run.result);
      assert.ok(physical.state.tick > endpoint);
      assert.equal(physical.state.status, 'stopped');
    } else {
      const stopped = run.state;
      assert.equal(run.phase, 'result');
      for (let tick = 0; tick < 90; tick++) run.step();
      assert.deepEqual(run.state.motion, stopped.motion);
      assert.deepEqual(run.state.wind, stopped.wind);
      run.step(undefined, 0, true);
      assert.equal(run.phase, 'finished');
      const replay = readReplay(run.exportReplay());
      assert.equal(replay.frames.length, stopped.tick - 1);
      assert.equal(replay.dismissal.through, stopped.tick + 90);
      assert.equal(replay.dismissal.frames.get(replay.dismissal.through).confirm, true);
    }
  });
}

const cupFixture = new URL('../analysis/fixtures/finland-k105-cup-dismissal-dos.json.gz', import.meta.url);
const cup = JSON.parse(gunzipSync(readFileSync(cupFixture)));
const windFields = row => [row.wind0, row.wind1, row.wind2, row.wind3, row.wind4];

function clockTime(seed) {
  return new Date(2026, 10, 30, seed >>> 8 & 255, seed & 255, seed >>> 24, (seed >>> 16 & 255) * 10);
}

for (const capture of cup.runs) {
  test(`the live cup runner matches DOS scored dismissal in ${capture.name}`, () => {
    const { initial, firstScoredDraw, ended, nextGate, stop } = capture;
    const run = createRun(hill, initial.seed, {
      wind: decodeWind(windFields(initial)), automaticGate: false, dismissResults: true,
      hillRecord: capture.previousRecord,
      recordTime: () => {
        assert.notEqual(capture.recordSeed, undefined);
        return clockTime(capture.recordSeed);
      },
    });
    const inputs = new Map(capture.inputs.map(([tick, buttons, dy]) => [tick, { buttons, dy }]));
    const samples = new Map(capture.samples.map(row => [row[0],
      Object.fromEntries(cup.columns.map((key, index) => [key, row[index]]))]));
    let held = 0;
    let stopped;
    let compared = 0;
    for (let tick = 2; tick <= ended.tick; tick++) {
      const { buttons, dy } = inputs.get(tick) ?? { buttons: held, dy: 0 };
      const stepping = run.step({ buttons, dx: 0, dy, buttonChanges: buttons === held ? [] : [buttons] });
      held = buttons;
      assert.equal(stepping, tick < ended.tick);
      if (run.phase === 'result') stopped ??= tick;
      const sample = samples.get(tick);
      if (!sample) continue;
      const { motion, wind, phase } = run.state;
      assert.deepEqual([motion.x, motion.height, motion.velocityX, motion.velocityDown, motion.speed, motion.airborne, phase],
        [sample.x, sample.height, sample.vx, sample.vy, sample.velocity, Boolean(sample.airborne), sample.phase],
        `motion at tick ${tick}`);
      assert.deepEqual(encodeWind(wind), windFields(sample), `wind at tick ${tick}`);
      assert.equal(wind.seed, sample.seed, `RNG at tick ${tick}`);
      if (sample.result) assert.equal(Math.max(...run.result.revealTicks), sample.lastJudge);
      compared++;
    }
    assert.equal(compared, capture.samples.length);
    assert.equal(run.recordSeed, capture.recordSeed);
    assert.equal(stopped, stop?.tick);
    assert.deepEqual([run.result.distance, run.result.scoringDistance, run.result.total, ...run.result.marks],
      [firstScoredDraw.distance, firstScoredDraw.scoringDistance, firstScoredDraw.score,
        firstScoredDraw.mark0, firstScoredDraw.mark1, firstScoredDraw.mark2, firstScoredDraw.mark3, firstScoredDraw.mark4]);
    assert.equal(run.state.tick, ended.tick);
    if (nextGate) {
      const next = createCupRun(hill, { wind: run.state.wind }, clockTime(nextGate.seed));
      next.step();
      assert.equal(next.state.wind.seed, nextGate.seed);
      assert.deepEqual(encodeWind(next.state.wind), windFields(nextGate));
    }
    const replay = readReplay(run.exportReplay());
    assert.equal(replay.recordSeed, capture.recordSeed);
    assert.equal(replay.dismissal.through, ended.tick - 1);
  });
}
