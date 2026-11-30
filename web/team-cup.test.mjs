import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createTeamCup, loadTeamCup } from './cup.mjs';

const hillId = 'raven-ridge';
const teams = ['Alpine', 'Snow', 'Summit', 'Valley'].map(name => ({
  name,
  members: Array.from({ length: 4 }, (_, index) => `${name} jumper ${index + 1}`),
}));
const disqualified = { distance: 0, scoringDistance: 0, countedMarks: [], disqualified: true };
const cleanJump = { distance: 105, scoringDistance: 105, countedMarks: [20, 19.5, 20] };
const fixture = JSON.parse(readFileSync(new URL('../analysis/fixtures/team-cup-finland-dos.json', import.meta.url), 'utf8'));

test('Team Cup matches the DOS order, cumulative score and awards for all 32 jumps at Finland K105', () => {
  const cup = createTeamCup(teams, [hillId]);
  const event = fixture.scoredEvent;
  assert.equal(event.turns.length, 32);
  for (const observed of event.turns) {
    const { player, round, member } = cup.nextJump();
    assert.deepEqual([round, player + 1 + 4 * (member - 1)], [observed.round, observed.slot]);
    const countedMarks = observed.marks.filter((_, index) => observed.counted[index]);
    const result = { ...observed, countedMarks, disqualified: !countedMarks.length };
    assert.equal(cup.previewJump(result).score, observed.teamScore);
    cup.recordJump(result);
    const rows = cup.nextJump() ? cup.eventResults : cup.lastEvent.results;
    assert.equal(rows.find(row => row.player === player).score, observed.teamScore,
      `round ${observed.round}, slot ${observed.slot}`);
  }
  for (const row of cup.lastEvent.results) {
    assert.deepEqual([row.score, row.place, row.points],
      [event.teamScores[row.player], event.places[row.player], event.cupPoints[row.player]]);
  }
  assert.equal(cup.nextJump(), null);
});

test('Team Cup applies the DOS gate-timeout penalty to all eight team attempts', () => {
  const event = fixture.gateTimeouts;
  const cup = createTeamCup([teams[event.team - 1]], [hillId]);
  for (const observed of event.turns) {
    const { round, member } = cup.nextJump();
    assert.deepEqual([round, event.team + 4 * (member - 1)], [observed.round, observed.slot]);
    const countedMarks = observed.marks.filter((_, index) => observed.counted[index]);
    cup.recordJump({ ...observed, countedMarks, disqualified: !countedMarks.length });
    const [standing] = cup.nextJump() ? cup.eventResults : cup.lastEvent.results;
    assert.equal(standing.score, observed.teamScore);
  }
  assert.equal(cup.lastEvent.results[0].score, event.teamScore);
  assert.equal(cup.nextJump(), null);
});

test('Team Cup holds team order across all four members and both rounds', () => {
  let cup = createTeamCup(teams, [hillId, 'high-divide']);
  for (const round of [1, 2]) {
    for (const member of [1, 2, 3, 4]) {
      for (const [player, team] of teams.entries()) {
        assert.deepEqual(cup.nextJump(), {
          player, name: team.members[member - 1], teamName: team.name, hillId, event: 1, round, member,
          jumpNumber: ((round - 1) * 4 + (member - 1)) * teams.length + player + 1,
        });
        cup.recordJump(disqualified);
        assert.equal(cup.canSave, round === 2 && member === 4 && player === 3);
      }
    }
  }
  assert.deepEqual(cup.lastEvent.results.map(row => [row.place, row.score, row.points, row.jumps.length]),
    teams.map(() => [1, -1032, 200, 8]));
  cup = loadTeamCup(cup.save());
  assert.deepEqual(cup.nextJump(), {
    player: 3, name: 'Valley jumper 1', teamName: 'Valley', hillId: 'high-divide', event: 2, round: 1, member: 1,
    jumpNumber: 33,
  });
});

test('Team Cup awards all four places and each jump adds to the cumulative hill score', () => {
  const cup = createTeamCup(teams, [hillId, 'high-divide']);
  const missedGates = [1, 3, 0, 2];
  for (let jump = 0; jump < 32; jump++) {
    const { player, member, round } = cup.nextJump();
    const attempt = 4 * (round - 1) + member;
    cup.recordJump(attempt <= missedGates[player] ? disqualified : cleanJump);
  }
  assert.deepEqual(cup.standings.map(row => [row.player, row.score]), [[2, 200], [0, 160], [3, 120], [1, 100]]);
  assert.equal(cup.lastEvent.results[0].score, 956);
  for (const player of [1, 3, 0, 2]) {
    const next = cup.nextJump();
    assert.deepEqual([next.player, next.round, next.member, next.hillId], [player, 1, 1, 'high-divide']);
    cup.recordJump(disqualified);
  }
});

test('Team Cup requires four jumpers per team and validates its saved roster', () => {
  assert.throws(() => createTeamCup([{ name: 'Team', members: ['One', 'Two'] }], [hillId]), /four jumper names/i);
  assert.throws(() => loadTeamCup('{"version":1,"players":["A"],"schedule":["raven-ridge"],"jumps":[]}'),
    /four jumper names/i);
});
