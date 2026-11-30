import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createCpuProfile, teamCupCpuLevels, worldCupCpuLevels } from '../analysis/cpu-controls.mjs';
import { GameRandom } from '../analysis/game-random.mjs';
import { decodeWind, drawInitialWind, encodeWind } from '../analysis/wind.mjs';
import { createTeamCup, createWorldCup, loadTeamCup, loadWorldCup } from './cup.mjs';
import { defaultHill, hills } from './hills.mjs';

const { runs } = JSON.parse(readFileSync(new URL('../analysis/fixtures/dos-cup-cpu-profiles.json', import.meta.url), 'utf8'));
const setupClock = JSON.parse(readFileSync(new URL('../analysis/fixtures/dos-cup-setup-clock.json', import.meta.url), 'utf8'));
const disqualified = { distance: 0, scoringDistance: 0, countedMarks: [], disqualified: true };
const base = ({ level, takeoffBias, flightBias }) => ({ level, takeoffBias, flightBias });

function createReferenceCup(mode, slots, schedule, options) {
  if (mode === 'world') {
    const players = slots.filter(slot => !slot.cpu).map(({ slot }) => `Player ${slot}`);
    const cpu = slots.filter(slot => slot.cpu);
    const opponents = cpu.map(({ slot }) => ({ name: `Opponent ${slot}`, level: worldCupCpuLevels[slot - 9] }));
    assert.deepEqual(opponents.map(opponent => opponent.level), cpu.map(slot => slot.difficulty));
    return {
      cup: createWorldCup(players, schedule, [], { ...options, opponents }),
      load: loadWorldCup,
      slotForTurn: ({ player }) => slots[player].slot,
    };
  }
  const enabledTeams = slots.filter(slot => slot.slot <= 4);
  const teams = enabledTeams.map(({ slot, cpu, difficulty }) => {
    if (cpu) assert.equal(difficulty, teamCupCpuLevels[slot - 1]);
    return { name: `Team ${slot}`, members: ['A', 'B', 'C', 'D'],
      ...(cpu && { cpuLevel: teamCupCpuLevels[slot - 1] }) };
  });
  return {
    cup: createTeamCup(teams, schedule, [], options),
    load: loadTeamCup,
    slotForTurn: ({ player, member }) => enabledTeams[player].slot + 4 * (member - 1),
  };
}

function verifyHill(cup, hill, slotForTurn, clockSeed, resumed = false) {
  const random = clockSeed === undefined ? null : new GameRandom(clockSeed);
  const wind = random ? drawInitialWind(random) : decodeWind(hill.wind);
  assert.deepEqual(encodeWind(wind), hill.wind);
  if (random) assert.equal(resumed ? clockSeed : random.seed, hill.tendencySeed);
  assert.equal(cup.beginHill(wind, hill.tendencySeed), hill.afterTendencies);
  const slots = new Map(hill.slots.map(slot => [slot.slot, slot]));
  const event = cup.nextJump().event;
  let compared = 0;
  while (cup.nextJump()?.event === event) {
    const turn = cup.nextJump();
    const native = slots.get(slotForTurn(turn));
    assert.ok(native, `native slot at turn ${turn.jumpNumber}`);
    assert.deepEqual(encodeWind(turn.wind), hill.wind);
    if (native.cpu) {
      assert.deepEqual(turn.cpu, {
        ...base(native), takeoffTendency: native.takeoffTendency, flightTendency: native.flightTendency,
      }, `K${hill.k}, slot ${native.slot}, round ${turn.round}`);
      compared++;
    } else assert.equal(turn.cpu, undefined);
    cup.recordJump(disqualified);
  }
  assert.equal(compared, hill.slots.filter(slot => slot.cpu).length * 2);
}

for (const reference of runs) {
  test(`CPU roster and hill initialization match DOS in ${reference.name}`, () => {
    const [first] = reference.hills;
    const schedule = reference.hills.map(({ k }) => hills.find(hill => hill.kPoint === k).id);
    const options = { profileSeed: reference.rosterSeed, profileScratch: reference.scratch };
    const { cup, load, slotForTurn } = createReferenceCup(reference.mode, first.slots, schedule, options);
    assert.equal(reference.menuSeed, reference.rosterSeed);
    assert.equal(cup.rosterSeed, reference.afterRoster);
    assert.equal(cup.profileScratch, reference.afterScratch);
    const [continued, ...remaining] = reference.hills.slice(1);
    verifyHill(cup, first, slotForTurn, reference.preset);
    if (continued && reference.resume) {
      const saved = cup.save();
      const restored = load(saved);
      assert.deepEqual(restored.nextJump(), cup.nextJump());
      assert.deepEqual(JSON.parse(restored.save()).cpuProfiles, JSON.parse(saved).cpuProfiles);
      assert.notEqual(reference.resume.tendencySeed, continued.tendencySeed);
      verifyHill(restored, reference.resume, slotForTurn, reference.resume.clockSeed, true);
    }
    if (continued) verifyHill(cup, continued, slotForTurn, reference.preset);
    assert.equal(remaining.length, 0);
  });
}

for (const { mode, previous, checkpoints, startClocks, roster, hill } of setupClock.runs) {
  test(`${mode} Cup keeps the setup seed after ${previous === 'replay' ? 'Replay Studio' : 'a fresh launch'} until its roster is built`, () => {
    const menu = checkpoints['cup after hills'];
    assert.equal(menu.lastCaller, 0x1f35e);
    for (const label of ['hover start', 'idle on start']) {
      assert.equal(checkpoints[label].lastClock, menu.lastClock);
      assert.equal(checkpoints[label].seed, menu.seed);
    }
    assert.equal(roster.seed, menu.seed);
    assert.notEqual(roster.seed, checkpoints['main menu'].seed);
    if (previous === 'replay') assert.notEqual(roster.seed, checkpoints['replay interrupted'].seed);
    assert.deepEqual(startClocks.map(({ caller }) => caller), [0x12012, 0x16504, 0x185c2]);
    const windSeed = startClocks.at(-1).seed;
    assert.notEqual(windSeed, roster.seed);

    const { cup, slotForTurn } = createReferenceCup(mode, hill.slots, [defaultHill.id], {
      profileSeed: menu.seed, profileScratch: roster.scratch,
    });
    assert.equal(cup.rosterSeed, roster.afterSeed);
    assert.equal(cup.profileScratch, roster.afterScratch);
    verifyHill(cup, hill, slotForTurn, windSeed);
  });
}

test('older checkpoints migrate their original CPU biases into the new save', () => {
  const snapshot = { version: 2, players: [], opponents: [{ name: 'CPU', level: 4 }], watchOpponents: false,
    schedule: [defaultHill.id, hills.at(-1).id], jumps: [disqualified, disqualified] };
  const migrated = loadWorldCup(JSON.stringify(snapshot));
  const saved = JSON.parse(migrated.save());
  assert.deepEqual(saved.cpuProfiles, [[createCpuProfile(new GameRandom(502), 4)]]);
  assert.equal(saved.version, 3);
  saved.cpuProfiles[0][0].level = 7;
  assert.throws(() => loadWorldCup(JSON.stringify(saved)), /Invalid saved CPU profiles/);
});
