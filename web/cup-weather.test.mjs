import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { finlandK105 } from '../analysis/finland-k105.mjs';
import { decodeWind, dosTimeSeed, encodeWind, initializeWind } from '../analysis/wind.mjs';
import { createTeamCup, createWorldCup, loadTeamCup, loadWorldCup } from './cup.mjs';
import { defaultHill } from './hills.mjs';
import { createCupRun, createRun, readReplay } from './simulation.mjs';

const fixture = JSON.parse(gunzipSync(readFileSync(new URL('../analysis/fixtures/world-cup-weather-dos.json.gz', import.meta.url))));
const [first] = fixture.sequence;
const nativeHill = { ...defaultHill, geometry: finlandK105 };
const disqualified = { distance: 0, scoringDistance: 0, countedMarks: [], disqualified: true };

function localTime([hours, minutes, seconds, hundredths]) {
  return new Date(2026, 10, 30, hours, minutes, seconds, hundredths * 10 + 9);
}

test('DOS clock seeding and initial wind match all five native binary32 values', () => {
  for (const { clock, seed, wind } of fixture.initializations) {
    assert.equal(dosTimeSeed(localTime(clock)), seed);
    assert.deepEqual(encodeWind(initializeWind(seed)), wind);
  }
  assert.deepEqual(fixture.initializations.map(({ wind }) => decodeWind(wind).speed), [2.233619213104248, 4.5, 0]);
});

test('a mixed World Cup carries the native wind through four jumps and reseeds each start', () => {
  let cup = createWorldCup(['First player', 'Second player'], [nativeHill.id], [], {
    wind: decodeWind(first.observations[0].slice(1)),
    opponents: [{ name: 'First opponent', level: 4 }, { name: 'Second opponent', level: 3 }],
  });
  assert.deepEqual(loadWorldCup(cup.save()).nextJump(), cup.nextJump());

  for (const { slot, clock, clockSeed, attemptSeed, profile, result, observations } of fixture.sequence) {
    const turn = cup.nextJump();
    assert.equal(Boolean(turn.cpu), Boolean(profile), `DOS slot ${slot}`);
    assert.equal(dosTimeSeed(localTime(clock)), clockSeed);
    assert.deepEqual(encodeWind(turn.wind), observations[0].slice(1), `start wind at DOS slot ${slot}`);
    // The browser roster generates its own base profiles. Use the measured
    // competition profile to compare the native attempt's controls and motion.
    const run = createCupRun(nativeHill, { ...turn, cpu: profile }, localTime(clock));
    assert.equal(run.state.wind.seed, attemptSeed);
    let compared = 0;
    while (run.phase !== 'finished') {
      run.step();
      const [tick, ...expected] = observations[compared] ?? [];
      if (run.state.tick === tick) {
        assert.deepEqual(encodeWind(run.state.wind), expected, `DOS slot ${slot}, tick ${tick}`);
        compared++;
      }
    }
    assert.equal(compared, observations.length);
    assert.equal(run.state.tick, observations.at(-1)[0]);
    if (!result) assert.equal(run.result.disqualified, true);
    else {
      assert.deepEqual([run.result.distance, run.result.scoringDistance, run.result.total, run.result.marks, run.result.counted],
        [result.distance, result.scoringDistance, result.score, result.marks, result.counted]);
    }

    const replay = readReplay(run.exportReplay());
    assert.equal(replay.seed, attemptSeed);
    assert.deepEqual(replay.wind, turn.wind);
    const playback = createRun(nativeHill, replay.seed, { automaticGate: false, wind: replay.wind });
    for (const input of replay.frames) playback.step(input);
    assert.deepEqual(playback.state, run.state);
    assert.deepEqual(playback.result, run.result);
    cup.recordJump(run.result.disqualified ? disqualified : {
      ...run.result, countedMarks: run.result.marks.filter((_, index) => run.result.counted[index]),
    }, run.state.wind);
    cup = loadWorldCup(cup.save());
  }
});

test('Team Cup saves weather and preserves a signed zero in replay exports', () => {
  const stillWind = decodeWind(fixture.initializations.at(-1).wind);
  const cup = createTeamCup([{ name: 'Team', members: ['A', 'B', 'C', 'D'] }], [defaultHill.id]);
  assert.equal(loadTeamCup(cup.save()).nextJump().wind, undefined);
  cup.recordJump(disqualified, { ...stillWind, seed: 123 });
  const resumed = loadTeamCup(cup.save());
  const turn = resumed.nextJump();
  assert.equal(turn.name, 'B');
  assert.deepEqual(turn.wind, stillWind);
  assert.ok(Object.is(turn.wind.x, -0));
  const run = createCupRun(defaultHill, turn, localTime(first.clock));
  run.step();
  const saved = JSON.parse(run.exportReplay());
  const replay = readReplay(JSON.stringify(saved));
  assert.equal(replay.seed, first.clockSeed);
  assert.deepEqual(replay.wind, stillWind);
  saved.wind[1] = 0x7f800000;
  assert.throws(() => readReplay(JSON.stringify(saved)), /Invalid wind state/);
  assert.throws(() => loadTeamCup(JSON.stringify({ ...JSON.parse(cup.save()), wind: saved.wind })), /Invalid wind state/);
});
