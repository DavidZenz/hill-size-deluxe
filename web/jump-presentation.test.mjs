import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { finlandK105 } from '../analysis/finland-k105.mjs';
import { readRows } from '../analysis/takeoff-sweep-compare.mjs';
import { defaultHill } from './hills.mjs';
import { createPracticeRun, createRun, gateSignal, resultPresentation } from './simulation.mjs';

const fixture = name => new URL(`../analysis/fixtures/${name}`, import.meta.url);
const { captures, lightCodes, judgePhases } = JSON.parse(readFileSync(fixture('dos-jump-presentation.json')));
const rows = readRows(fixture('finland-k105-example.csv'));
const first = rows[0];
const wind = {
  x: first.wind_x, y: first.wind_y, variation: first.wind_scale,
  speed: first.wind_magnitude, angle: first.wind_angle,
};
const hill = { ...defaultHill, geometry: finlandK105 };
const idle = { buttons: 0, dx: 0, dy: 0, buttonChanges: [] };

test('Practice matches the DOS gate light through expiry and leaves points hidden while waiting', () => {
  const capture = captures.gate;
  const run = createPracticeRun(hill);
  let light = 0;
  let transition = 0;
  for (let tick = 2; tick <= capture.through; tick++) {
    run.step();
    assert.equal(run.state.tick, tick);
    if (capture.gate[transition]?.[0] === tick) light = capture.gate[transition++][1];
    assert.equal(gateSignal(run.state), lightCodes[light], `gate light at DOS tick ${tick}`);
    if (!run.result) continue;
    assert.deepEqual(resultPresentation(run.result, run.lastJudgeTick, run.lastMotionTick), { marks: [], showPoints: false });
  }
  assert.equal(transition, capture.gate.length);
  assert.equal(capture.totalTick, null);
  assert.equal(run.phase, 'gate-timeout');
  assert.equal(run.result.total, capture.points);
  assert.equal(run.lastMotionTick, 1085);
  run.step(idle, 0, true);
  assert.equal(run.phase, 'finished');
});

for (const name of ['replay', 'fall', 'disqualified']) {
  test(`the ${name} result reveals marks and points on the native DOS ticks`, () => {
    const capture = captures[name];
    const run = createRun(hill, first.rng, { wind, automaticGate: false });
    let light = 0;
    let transition = 0;
    for (let tick = 2; tick <= capture.through; tick++) {
      const row = rows[tick - 2];
      let buttons = row ? row.left + 2 * row.right : 0;
      if (name === 'fall' && tick >= 336 && tick <= 348) buttons = 1;
      if (name === 'disqualified') buttons = Number(tick === 65 || tick === 86);
      run.step({ ...idle, buttons, dy: row?.motion_y ?? 0 });
      assert.equal(run.state.tick, tick);
      if (capture.gate[transition]?.[0] === tick) light = capture.gate[transition++][1];
      assert.equal(gateSignal(run.state) || 'off', lightCodes[light]);
      if (!run.result) continue;
      assert.equal(run.lastJudgeTick, capture.lastJudgeTick);
      const actual = resultPresentation(run.result, run.lastJudgeTick, run.lastMotionTick);
      const expected = name === 'disqualified' ? [] : capture.judges.map(({ ranges }) => {
        const index = ranges.findIndex(range => range && range[0] <= tick && tick <= range[1]);
        return judgePhases[index] ?? 'pending';
      });
      assert.deepEqual(actual.marks, expected, `${name} judge display at DOS tick ${tick}`);
      assert.equal(actual.showPoints, tick >= capture.totalTick, `${name} points at DOS tick ${tick}`);
    }
    assert.equal(transition, capture.gate.length);
    assert.equal(run.result.total, capture.points);
    assert.deepEqual(run.result.marks, capture.judges.map(({ mark }) => mark));
  });
}
