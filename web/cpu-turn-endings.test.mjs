import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { finlandK105 } from '../analysis/finland-k105.mjs';
import { encodeWind } from '../analysis/wind.mjs';
import { defaultHill } from './hills.mjs';
import { createCupRun, createRun, readReplay, replayInput } from './simulation.mjs';

const evidence = JSON.parse(readFileSync(new URL('../analysis/fixtures/dos-cpu-turn-endings.json', import.meta.url)));
const { recordings } = JSON.parse(gunzipSync(readFileSync(new URL('../analysis/fixtures/finland-k105-cpu-dos.json.gz', import.meta.url))));
const hill = { ...defaultHill, geometry: finlandK105 };

for (const native of recordings.filter(recording => recording.result)) {
  test(`CPU ${native.id} retains the native score with both cup endings and plays the full replay`, () => {
    const seed = native.seedBeforeInit;
    const time = new Date(2026, 10, 30, seed >>> 8 & 255, seed & 255, seed >>> 24, (seed >>> 16 & 255) * 10);
    const turn = { cpu: native.profile, wind: native.initialWind };
    const hidden = createCupRun(hill, { ...turn, watchOpponent: false }, time);
    const watched = createCupRun(hill, { ...turn, watchOpponent: true }, time);
    const tickColumn = native.columns.indexOf('tick');
    const phaseColumn = native.columns.indexOf('phase');
    const contact = native.rows.find(row => row[phaseColumn] >= 11)[tickColumn] - 1;
    const stop = native.rows.at(-1)[tickColumn];

    for (let tick = 2; tick <= contact; tick++) {
      hidden.step();
      // The mouse may move while watching, but the CPU still supplies the controls.
      watched.step({ buttons: 0, dx: 1, dy: 9, buttonChanges: [] });
    }
    assert.equal(evidence.withoutViewing.tick, evidence.withoutViewing.contactTick);
    assert.ok(evidence.withoutViewing.speed > 0.01);
    assert.equal(hidden.phase, 'finished');
    assert.equal(hidden.state.tick, contact);
    assert.deepEqual(hidden.state, watched.state);
    assert.deepEqual(hidden.result, watched.result);
    assert.deepEqual([hidden.result.distance, hidden.result.total, hidden.result.marks],
      [native.result.distance, native.result.score, native.result.marks]);

    for (let tick = contact + 1; tick <= stop; tick++) watched.step();
    assert.equal(evidence.withViewing.exit, 0);
    assert.ok(evidence.withViewing.speed <= 0.01);
    assert.equal(watched.phase, 'result');
    assert.equal(watched.state.tick, stop);
    assert.notDeepEqual(encodeWind(watched.state.wind), encodeWind(hidden.state.wind));
    const stopped = watched.state;
    for (let tick = 0; tick < 440; tick++) watched.step();
    assert.equal(watched.phase, 'result');
    assert.deepEqual(watched.state.motion, stopped.motion);
    assert.deepEqual(watched.state.wind, stopped.wind);
    watched.step(undefined, 0, true);
    assert.equal(watched.phase, 'finished');

    for (const run of [hidden, watched]) {
      const replay = readReplay(run.exportReplay());
      assert.equal(replay.finishAtContact, run === hidden ? true : undefined);
      assert.equal(Boolean(replay.dismissal), run === watched);
      const playback = createRun(hill, replay.seed, { automaticGate: false, wind: replay.wind });
      let held = 0;
      for (let tick = 2; tick <= stop; tick++) {
        const input = replayInput(replay, playback.ticks + 1, held);
        assert.ok(input);
        held = input.buttons;
        playback.step(input);
      }
      assert.deepEqual(playback.state, stopped);
      assert.deepEqual(playback.result, run.result);
    }
  });
}
