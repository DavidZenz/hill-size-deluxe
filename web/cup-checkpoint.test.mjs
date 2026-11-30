import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { decodeWind, encodeWind, initializeWind } from '../analysis/wind.mjs';
import { createTeamCup, createWorldCup, loadTeamCup, loadWorldCup } from './cup.mjs';
import { hills } from './hills.mjs';
import { createCupRun } from './simulation.mjs';

const reference = JSON.parse(readFileSync(new URL('../analysis/fixtures/cup-checkpoints-dos.json', import.meta.url), 'utf8'));
const teamEvent = JSON.parse(readFileSync(new URL('../analysis/fixtures/team-cup-finland-dos.json', import.meta.url), 'utf8')).scoredEvent;
const course = reference.hillScheduleKPoints.map(kPoint => hills.find(hill => hill.kPoint === kPoint));
const schedule = course.map(hill => hill.id);
const disqualified = { distance: 0, scoringDistance: 0, countedMarks: [], disqualified: true };

function clockTime(seed) {
  return new Date(2026, 10, 30, (seed >>> 8) & 255, seed & 255, seed >>> 24, ((seed >>> 16) & 255) * 10);
}

function verifyNextHill(cup, observed, wind) {
  assert.equal(cup.nextJump().wind, undefined);
  assert.deepEqual([cup.nextJump().event, cup.nextJump().round, cup.nextJump().player + 1, course[1].kPoint],
    [observed.hillNumber, observed.round, observed.player, observed.kPoint]);
  cup.beginHill(wind);
  assert.equal(cup.canSave, false);
  assert.throws(() => cup.save(), /before continuing/);
  const jump = createCupRun(course[1], cup.nextJump(), clockTime(observed.seed));
  jump.step();
  assert.equal(jump.state.tick, observed.tick);
  assert.deepEqual(encodeWind(jump.state.wind), observed.wind);
  assert.equal(jump.state.wind.seed, observed.seed);
}

test('World Cup matches the DOS checkpoint and starts fresh wind on every supported resume', () => {
  const native = reference.world;
  const cup = createWorldCup(['Player 1'], schedule);
  const [roundOne, roundTwo] = native.firstHillGates;
  assert.equal(cup.canSave, false);
  cup.beginHill(decodeWind(roundOne.wind));
  cup.recordJump(disqualified, decodeWind(roundTwo.wind));
  assert.equal(cup.canSave, false);
  assert.equal(cup.eventResults[0].score, roundTwo.score);
  assert.deepEqual(encodeWind(cup.nextJump().wind), roundTwo.wind);
  cup.recordJump(disqualified, decodeWind(native.savedStandings.wind));
  const saved = cup.save();
  assert.equal(Object.hasOwn(JSON.parse(saved), 'wind'), false);
  assert.equal(cup.lastEvent.results[0].score, native.savedStandings.score);
  assert.equal(cup.standings[0].score, native.savedStandings.cupPoints);
  verifyNextHill(cup, native.continuingGate, decodeWind(native.continuingGate.wind));

  for (const [standing, gate] of [[native.sameSessionLoadedStandings, native.sameSessionResumedGate],
    [native.coldLoadedStandings, native.coldResumedGate]]) {
    const reopened = loadWorldCup(saved);
    assert.equal(reopened.standings[0].score, standing.cupPoints);
    assert.equal(reopened.lastEvent.results[0].score, standing.score);
    assert.notDeepEqual(gate.wind, native.savedStandings.wind);
    verifyNextHill(reopened, gate, decodeWind(gate.wind));
  }
  const fixed = native.fixedClock;
  verifyNextHill(loadWorldCup(saved), fixed.resumedGate, initializeWind(fixed.seed));
  assert.equal(native.finalSaveKeyPreservedCheckpoint, true);
  cup.recordJump(disqualified);
  cup.recordJump(disqualified);
  assert.equal(cup.lastEvent.results[0].score, native.finalStandings.score);
  assert.equal(cup.standings[0].score, native.finalStandings.cupPoints);
  assert.equal(cup.canSave, false);
  assert.throws(() => cup.save(), /after completing a hill/);
});

test('Team Cup restores the previous standings and generates the native next-hill wind', () => {
  const native = reference.team;
  // This earlier four-team capture includes every judged attempt and yielded
  // the same standings order as the save/resume capture.
  const teams = Array.from({ length: 4 }, (_, team) => ({
    name: `Team ${team + 1}`, members: ['First', 'Second', 'Third', 'Fourth'],
  }));
  const cup = createTeamCup(teams, schedule);
  assert.equal(cup.canSave, false);
  cup.beginHill(decodeWind(native.firstHillGates[0].wind));
  for (const observed of teamEvent.turns) {
    assert.equal(cup.canSave, false);
    const countedMarks = observed.marks.filter((_, index) => observed.counted[index]);
    cup.recordJump({ ...observed, countedMarks, disqualified: !countedMarks.length }, decodeWind(native.savedStandings.wind));
  }
  const saved = cup.save();
  const resumed = loadTeamCup(saved);
  assert.deepEqual(resumed.lastEvent.results, cup.lastEvent.results);
  assert.equal(resumed.standings.find(row => row.player === 0).score, native.coldLoadedStandings.cupPoints);
  assert.deepEqual(cup.standings.map(row => row.score), [200, 160, 120, 100]);
  assert.equal(resumed.nextJump().member, 1);
  assert.notDeepEqual(native.coldResumedGate.wind, native.savedStandings.wind);
  verifyNextHill(resumed, native.coldResumedGate, decodeWind(native.coldResumedGate.wind));
  const fixed = native.fixedClock;
  verifyNextHill(loadTeamCup(saved), fixed.resumedGate, initializeWind(fixed.seed));
});

test('a repeated course clears its weather and partial checkpoints are rejected', () => {
  const cup = createWorldCup(['Player 1'], [schedule[0], schedule[0]]);
  const wind = decodeWind(reference.world.savedStandings.wind);
  cup.beginHill(wind);
  cup.recordJump(disqualified, wind);
  cup.recordJump(disqualified, wind);
  assert.equal(cup.canSave, true);
  assert.equal(cup.nextJump().hillId, schedule[0]);
  assert.equal(cup.nextJump().wind, undefined);
  const saved = JSON.parse(cup.save());
  assert.throws(() => loadWorldCup(JSON.stringify({ ...saved, jumps: saved.jumps.slice(1) })), /Invalid World Cup save/);
});
