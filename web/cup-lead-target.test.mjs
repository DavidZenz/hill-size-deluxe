import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { estimateJumpDistance } from '../analysis/jump-judging.mjs';
import { createTeamCup, createWorldCup } from './cup.mjs';
import { defaultHill } from './hills.mjs';

const { inverse, cups } = JSON.parse(readFileSync(new URL('../analysis/fixtures/dos-cup-lead-targets.json', import.meta.url)));

test('the cup distance estimate matches native binary32 and whole-metre output in all scoring bands', () => {
  assert.equal(inverse.length, 21);
  for (const { k, points, distance, text } of inverse) {
    const estimate = estimateJumpDistance(k, points);
    assert.equal(estimate, distance, `K${k} at ${points} points`);
    assert.equal(String(Math.round(estimate)), text, `K${k} whole metres at ${points} points`);
  }
});

for (const { mode, entrants, k, turns } of cups) {
  test(`${mode} cup lead targets match the native gate before every observed jump`, () => {
    assert.equal(defaultHill.kPoint, k);
    const names = Array.from({ length: entrants }, (_, index) => `Entrant ${index + 1}`);
    const schedule = [defaultHill.id, defaultHill.id];
    const cup = mode === 'team' ? createTeamCup(names.map(name => ({
      name, members: Array.from({ length: 4 }, (_, index) => `${name} jumper ${index + 1}`),
    })), schedule) : createWorldCup(names, schedule);

    for (const observed of turns) {
      const turn = cup.nextJump();
      assert.deepEqual([turn.round, turn.player + 1 + 4 * ((turn.member ?? 1) - 1)], [observed.round, observed.slot]);
      const native = observed.gate;
      const target = cup.nextJumpTarget();
      if (native.points <= 0) assert.equal(target, null);
      else {
        assert.deepEqual(target, { points: native.points, distance: native.distance, meters: Number(native.distanceText) });
        assert.equal(target.points.toFixed(1), native.pointsText);
      }
      const countedMarks = observed.marks.filter((_, index) => observed.counted[index]);
      cup.recordJump({ distance: observed.distance, scoringDistance: observed.scoringDistance, countedMarks });
    }
    if (mode === 'world') {
      assert.equal(cup.nextJump().event, 2);
      assert.equal(cup.nextJumpTarget(), null);
    }
  });
}
