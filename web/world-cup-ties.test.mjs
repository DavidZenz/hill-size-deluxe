import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createWorldCup, loadWorldCup } from './cup.mjs';
import { hills } from './hills.mjs';

const fixture = new URL('../analysis/fixtures/dos-world-cup-two-hill-ties.json', import.meta.url);
const { entrants, starts, results, awards } = JSON.parse(readFileSync(fixture));
const referenceHills = ['raven-ridge', 'iron-ledge'];
const bySlot = rows => new Map(rows.map(row => [row.player + 1, row]));

test('World Cup matches DOS mixed results, shared places and turn order across two hills', () => {
  let cup = createWorldCup(entrants, referenceHills);
  assert.equal(starts.length, 12);
  assert.equal(results.length, starts.length);
  assert.deepEqual(awards.map(award => award.points), [[100, 80, 80], [180, 180, 160]]);
  let attempted = new Set();
  for (const [index, observed] of results.entries()) {
    const start = starts[index];
    const turn = cup.nextJump();
    assert.equal(start.key, observed.key);
    assert.equal(start.entrants, entrants.length);
    assert.equal(start.scheduledHills, cup.eventCount);
    assert.deepEqual([turn.event, turn.round, turn.player + 1], [observed.hill, observed.round, observed.slot]);
    assert.equal(hills.find(hill => hill.id === turn.hillId).kPoint, start.kPoint);
    assert.equal(cup.nextJumpTarget()?.points ?? null, start.target > 0 ? start.target : null, start.key);

    const countedMarks = observed.marks.filter((_, judge) => observed.counted[judge]);
    const jump = { ...observed, countedMarks, fell: observed.fall > 0 };
    const place = observed.ranks[observed.slot - 1];
    assert.deepEqual(cup.previewJump(jump), { score: observed.total, place }, observed.key);
    cup.recordJump(jump);
    attempted.add(observed.slot);
    const hillFinished = cup.canSave || !cup.nextJump();
    const hillResults = bySlot(hillFinished ? cup.lastEvent.results : cup.eventResults);
    assert.equal(hillResults.get(observed.slot).score, observed.total, observed.key);
    for (const slot of attempted) assert.equal(hillResults.get(slot).place, observed.ranks[slot - 1], observed.key);

    if (hillFinished) {
      const standing = bySlot(cup.standings);
      const award = awards[observed.hill - 1];
      assert.equal(award.scheduledHills, cup.eventCount);
      assert.deepEqual(entrants.map((_, i) => standing.get(i + 1).score), award.points);
      assert.deepEqual(entrants.map((_, i) => standing.get(i + 1).place), award.places);
      assert.deepEqual(cup.standings.map(({ player }) => player + 1), award.order);
      assert.deepEqual(entrants.map((_, i) => hillResults.get(i + 1).score), award.totals);
      attempted = new Set();
      if (cup.canSave) {
        const saved = cup.save();
        const expectedTurn = cup.nextJump();
        cup = loadWorldCup(saved);
        assert.equal(cup.save(), saved);
        assert.deepEqual(cup.nextJump(), expectedTurn);
      }
    }
  }
  assert.equal(cup.nextJump(), null);
  assert.deepEqual(cup.standings.map(({ player, place, score }) => [player + 1, place, score]),
    [[1, 1, 180], [2, 1, 180], [3, 3, 160]]);
});
