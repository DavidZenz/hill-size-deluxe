import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createWorldCup, loadWorldCup } from './cup.mjs';

const participants = ['Player 1', 'Player 2', 'Player 3'];
const hillId = 'raven-ridge';
const disqualified = { distance: 0, scoringDistance: 0, countedMarks: [], disqualified: true };
const longJump = { distance: 109.25, scoringDistance: 109, countedMarks: [20, 19.5, 20] };
const ranking = rows => rows.map(({ player, place, score }) => [player + 1, place, score]);

test('World Cup matches DOS turn order, timeout scores, placement and awards on Finland K105', () => {
  const fixture = JSON.parse(readFileSync(new URL('../analysis/fixtures/world-cup-finland-dos.json', import.meta.url), 'utf8'));
  const cup = createWorldCup(fixture.players, [hillId]);
  for (const turn of fixture.turns) {
    assert.equal(cup.nextJump().player + 1, turn.player);
    assert.equal(cup.nextJump().round, turn.round);
    assert.equal(cup.nextJumpTarget(), null);
    assert.deepEqual(cup.previewJump(disqualified), {
      score: turn.scores[turn.player - 1], place: turn.places[turn.player - 1],
    });
    assert.equal(cup.nextJump().player + 1, turn.player);
    cup.recordJump(disqualified);
    const byPlayer = new Map((cup.nextJump() ? cup.eventResults : cup.lastEvent.results).map(row => [row.player, row]));
    for (const [player, score] of turn.scores.entries()) {
      assert.equal(byPlayer.get(player)?.score ?? null, score, `after round ${turn.round}, slot ${turn.player}`);
      assert.equal(byPlayer.get(player)?.place ?? null, turn.places[player]);
    }
  }
  assert.deepEqual(cup.standings.map(row => row.score), fixture.cupPoints);
  assert.equal(cup.nextJump(), null);
});

test('World Cup adds second-round distance and marks to the prior score before truncation', () => {
  const cup = createWorldCup(participants, [hillId, 'high-divide']);
  cup.recordJump(longJump);
  cup.recordJump(longJump);
  cup.recordJump(disqualified);
  assert.deepEqual(ranking(cup.eventResults), [
    [1, 1, Math.fround(126.6)], [2, 1, Math.fround(126.6)], [3, 3, -129],
  ]);
  assert.throws(() => cup.save(), /after completing a hill/);
  for (const [player, jump] of [[2, disqualified], [1, longJump], [0, longJump]]) {
    assert.equal(cup.nextJump().player, player);
    cup.recordJump(jump);
  }
  const resumed = loadWorldCup(cup.save());
  assert.deepEqual(ranking(resumed.lastEvent.results), [
    [1, 1, Math.fround(253.3)], [2, 1, Math.fround(253.3)], [3, 3, -258],
  ]);
  assert.deepEqual(ranking(resumed.standings), [[1, 1, 100], [2, 1, 100], [3, 3, 60]]);
  assert.deepEqual(resumed.nextJump(), {
    player: 2, name: participants[2], hillId: 'high-divide', event: 2, round: 1, jumpNumber: 7,
  });
  assert.equal(loadWorldCup(resumed.save()).save(), resumed.save());
});

test('World Cup distributes all 16 placement awards', () => {
  const names = Array.from({ length: 16 }, (_, i) => `Player ${i + 1}`);
  const cup = createWorldCup(names, [hillId]);
  for (let index = 0; index < names.length; index++) {
    cup.recordJump({ ...longJump, distance: 100 + index, scoringDistance: 100 + index });
  }
  for (let index = 0; index < names.length; index++) cup.recordJump(disqualified);
  assert.deepEqual(cup.lastEvent.results.map(row => row.points), [
    100, 80, 60, 50, 45, 40, 36, 32, 29, 26, 24, 22, 20, 18, 16, 15,
  ]);
  assert.deepEqual(cup.lastEvent.results.map(row => row.player), names.map((_, index) => index).reverse());
});

test('World Cup rejects extra jumps, invalid score fields and unknown hills', () => {
  assert.throws(() => createWorldCup(['A'], ['unknown']), /choose the hills/i);
  const cup = createWorldCup(['A'], [hillId]);
  assert.throws(() => cup.recordJump({ ...longJump, countedMarks: [21, 20, 20] }), /invalid jump result/i);
  assert.equal(cup.nextJump().jumpNumber, 1);
  cup.recordJump(longJump);
  cup.recordJump(disqualified);
  assert.throws(() => cup.recordJump(longJump), /complete/i);
  assert.throws(() => loadWorldCup('{"version":1}'), /invalid World Cup save/i);
});
