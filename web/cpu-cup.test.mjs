import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTeamCup, createWorldCup, loadTeamCup, loadWorldCup } from './cup.mjs';
import { initializeWind } from '../analysis/wind.mjs';
import { defaultHill, hills } from './hills.mjs';
import { createCpuRun, createRun, readReplay } from './simulation.mjs';

const hillId = defaultHill.id;
const opponent = { name: 'Opponent', level: 4 };
const disqualified = { distance: 0, scoringDistance: 0, countedMarks: [], disqualified: true };

test('CPU opponents keep their cup profile and display preference after reloading', () => {
  const schedule = [hillId, hills.at(-1).id];
  const cup = createWorldCup(['Player'], schedule, [], { opponents: [opponent], watchOpponents: false });
  assert.equal(cup.nextJump().cpu, undefined);
  cup.recordJump(disqualified);
  const cpuTurn = cup.nextJump();
  assert.equal(cpuTurn.cpu.level, 4);
  assert.equal(cpuTurn.watchOpponent, false);
  for (let turn = 1; turn < 4; turn++) cup.recordJump(disqualified);
  assert.ok(cup.nextJump().cpu);
  assert.deepEqual(loadWorldCup(cup.save()).nextJump(), cup.nextJump());

  const team = createTeamCup([
    { name: 'Local team', members: ['A', 'B', 'C', 'D'] },
    { name: 'CPU team', members: ['E', 'F', 'G', 'H'], cpuLevel: 2 },
  ], schedule);
  team.recordJump(disqualified);
  assert.equal(team.nextJump().name, 'E');
  assert.equal(team.nextJump().cpu.level, 2);
  team.recordJump(disqualified);
  assert.equal(team.nextJump().name, 'B');
  assert.equal(team.nextJump().cpu, undefined);
  for (let turn = 2; turn < 16; turn++) team.recordJump(disqualified);
  assert.ok(team.nextJump().cpu);
  assert.deepEqual(loadTeamCup(team.save()).nextJump(), team.nextJump());
});

test('CPU jumps use the normal fixed-tick replay format', () => {
  for (const hill of [hills[0], defaultHill, hills.at(-1)]) {
    const cup = createWorldCup([], [hill.id], [], { opponents: [opponent], profileSeed: 502 });
    cup.beginHill(initializeWind(525), 525);
    const run = createCpuRun(hill, 525, cup.nextJump().cpu);
    while (run.step()) {}
    const replay = readReplay(run.exportReplay());
    const playback = createRun(replay.hill, replay.seed, { automaticGate: false });
    for (const frame of replay.frames) playback.step(frame);
    assert.deepEqual(replay.frames.find(frame => frame.buttons !== 0), {
      tick: 69, dx: 0, dy: 0, buttons: 1, buttonChanges: [1],
    });
    assert.deepEqual(playback.result, run.result);
    assert.deepEqual(playback.state, run.state);
  }
});
