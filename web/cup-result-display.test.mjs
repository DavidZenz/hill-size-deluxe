import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createTeamCup, createWorldCup } from './cup.mjs';
import { defaultHill } from './hills.mjs';
import { resultPresentation } from './simulation.mjs';

const { cases, kPoint } = JSON.parse(readFileSync(new URL('../analysis/fixtures/dos-cup-result-display.json', import.meta.url)));

for (const { mode, entrants, turns } of cases) {
  test(`${mode} cup shows the native hill score and provisional place at the result boundary`, () => {
    assert.equal(defaultHill.kPoint, kPoint);
    const names = Array.from({ length: entrants }, (_, index) => `Entrant ${index + 1}`);
    const cup = mode === 'team' ? createTeamCup(names.map(name => ({
      name, members: Array.from({ length: 4 }, (_, index) => `${name} jumper ${index + 1}`),
    })), [defaultHill.id]) : createWorldCup(names, [defaultHill.id]);

    for (const native of turns) {
      const next = cup.nextJump();
      const { player, member, round } = next;
      assert.deepEqual([round, player + 1 + 4 * ((member ?? 1) - 1)], [native.round, native.slot]);
      const before = cup.eventResults;
      assert.equal(before.find(row => row.player === player)?.score ?? 0, native.previous);
      const countedMarks = native.marks.filter((_, index) => native.counted[index]);
      const result = { distance: native.distance, scoringDistance: native.scoringDistance, countedMarks };
      // The points comparison depends only on the latest reveal.
      const displayResult = { ...result, revealTicks: [native.lastJudge], counted: [1] };
      assert.equal(resultPresentation(displayResult, native.lastJudge, native.displayed.tick - 1).showPoints, false);
      assert.equal(resultPresentation(displayResult, native.lastJudge, native.displayed.tick).showPoints, true);
      assert.deepEqual(cup.previewJump(result), { score: native.displayed.score, place: native.displayed.places[player] });
      assert.equal(native.displayed.score, native.total);
      assert.deepEqual(native.displayed.scores, native.scores);
      assert.deepEqual(native.displayed.places, native.places);
      assert.deepEqual(cup.nextJump(), next);
      assert.deepEqual(cup.eventResults, before);

      cup.recordJump(result);
      const published = cup.nextJump() ? cup.eventResults : cup.lastEvent.results;
      assert.deepEqual(published.map(row => [row.player, row.score, row.place]),
        native.scores.flatMap((score, index) => score <= -99998 ? [] : [[index, score, native.places[index]]])
          .sort((a, b) => a[2] - b[2]));
    }
  });
}
