import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { defaultHill } from '../web/hills.mjs';
import { createCpuRun, createPracticeRun, createRun, readReplay, replayInput } from '../web/simulation.mjs';
import { compareScore, rolloutFields, rolloutStyleFields } from './finland-live-compare.mjs';
import { advanceFlightStyle } from './jump-judging.mjs';
import { recordedJumpFields } from './recorded-jump.mjs';
import { recordedApproachCourse, recordedRolloutCourse } from './recorded-terrain.mjs';
import { differingFields } from './takeoff-sweep-compare.mjs';
import { decodeMeasuredSlopes } from './verify-recorded-jump.mjs';

const fixture = new URL('./fixtures/cross-hill-cpu-motion-dos.json.gz', import.meta.url);
const { columns, cases, practiceHandoffs } = JSON.parse(gunzipSync(readFileSync(fixture)));

test('DOS starts the next Cup jumper with the preceding final ski wobble', () => {
  const indexes = ['wobble3', 'wobble4'].map(field => columns.indexOf(field));
  for (const kPoint of [50, 250]) {
    const first = cases.find(capture => capture.kPoint === kPoint && capture.opponent === 1);
    const next = cases.find(capture => capture.kPoint === kPoint && capture.opponent === 5);
    assert.deepEqual(first.skiWobble, [0, 0]);
    assert.ok(next.skiWobble.some(value => value > 0));
    assert.deepEqual(next.skiWobble, indexes.map(index => first.frames.at(-1)[index]));
  }
});

test('DOS carries the two ski wobble values from Practice to another hill', () => {
  assert.equal(practiceHandoffs.length, 3);
  for (const { contact, dismissal, nextGate } of practiceHandoffs) {
    assert.deepEqual(contact.wobble, dismissal.wobble);
    const skiWobble = dismissal.wobble.slice(2);
    assert.ok(skiWobble.every(value => value > 0));
    const practice = createPracticeRun(defaultHill, { skiWobble });
    practice.step();
    assert.equal(practice.state.tick, nextGate.tick);
    assert.deepEqual(practice.state.wobble, nextGate.wobble);
  }
});

for (const capture of cases) {
  const scenario = capture.forcedSeed === undefined ? '' : ' with a controlled seed';
  test(`DOS K${capture.kPoint} CPU ${capture.opponent}${scenario} matches motion, judging and replay through full stop`, () => {
    const rows = capture.frames.map(frame => Object.fromEntries(columns.map((key, index) => [key, frame[index]])));
    const { p457e: takeoffX, x: startX } = rows[0];
    const distanceEvidence = { ...capture.distanceEvidence, slopes: decodeMeasuredSlopes(capture.distanceEvidence) };
    let row = rows[0];
    let terrain = recordedApproachCourse(row, startX, distanceEvidence);
    let controllerTerrain;

    function cpuTerrainAt(x, expectedX, sample) {
      assert.equal(x, expectedX, `CPU terrain query on tick ${row.tick}`);
      assert.ok(Number.isFinite(sample), `missing CPU terrain query on tick ${row.tick}`);
      return sample;
    }

    const geometry = {
      kPoint: capture.kPoint, startX, takeoffX,
      inrunHeight: x => terrain.inrunHeight(x),
      inrunSlope: x => terrain.inrunSlope(x),
      landingHeight(x) {
        if (x <= takeoffX) return cpuTerrainAt(x, row.x, controllerTerrain?.[0]);
        return terrain.landingHeight(x);
      },
      landingSlope: x => cpuTerrainAt(x, row.x, controllerTerrain?.[1]),
      surfaceHeight: x => terrain.surfaceHeight(x),
      flightSurfaceHeight: x => (terrain.flightSurfaceHeight ?? terrain.surfaceHeight)(x),
      surfaceAngle(x) {
        if (x === Math.fround(row.x + 5)) return cpuTerrainAt(x, Math.fround(row.x + 5), controllerTerrain?.[2]);
        return terrain.surfaceAngle(x);
      },
      surfaceSlope: x => terrain.surfaceSlope(x),
      measureLanding: (x, offset) => terrain.measureLanding(x, offset),
    };
    const hill = { ...defaultHill, kPoint: capture.kPoint, geometry };
    const run = createCpuRun(hill, capture.seed, capture.profile, { wind: capture.wind, skiWobble: capture.skiWobble });
    const states = [];
    let flightStyle = { cost: 0, airSeconds: 0, prepSeconds: 0 };
    let hasAirborneForces = false;

    function selectTerrain(index) {
      row = rows[index];
      assert.equal(row.tick, index + 2);
      controllerTerrain = capture.controllerTerrain[index];
      terrain = row.tick <= capture.contact ? recordedApproachCourse(row, startX, distanceEvidence)
        : recordedRolloutCourse(row, takeoffX);
      if (Number.isFinite(controllerTerrain?.[0]) && row.x > takeoffX) {
        assert.equal(controllerTerrain[0], row.collision_height, `CPU and collision terrain on tick ${row.tick}`);
      }
    }

    for (const [index] of rows.entries()) {
      selectTerrain(index);
      run.step();
      const state = run.state;
      states.push(state);
      const contact = row.tick === capture.contact;
      const stopped = row.tick === capture.stop;
      const touchedGround = contact || (rows[index - 1]?.airborne === 1 && row.airborne === 0);
      const fields = row.tick < capture.contact ? recordedJumpFields(state)
        : { ...rolloutFields(state), ...rolloutStyleFields(state) };
      if (row.tick < capture.contact) {
        flightStyle = advanceFlightStyle(flightStyle, run.previous, state.motion);
        Object.assign(fields, { wind_scale: state.wind.variation }, rolloutStyleFields({ flightStyle }));
        // DOS retains the preceding score until the next result is computed.
        delete fields.distance;
        delete fields.scoring_distance;
      }
      if (row.phase === 1) {
        // Gate animation never reads the prior jumper's targets or elapsed time.
        for (const field of ['p52ac', 'p5334', 'p5358', 'p5320', 'p5328', 'torso_target']) delete fields[field];
      }
      if (row.phase < 3) {
        delete fields.p5338;
        delete fields.p535c;
      }
      if (row.phase < 4) delete fields.p4c80;
      hasAirborneForces ||= Boolean(rows[index - 1]?.airborne);
      if (!hasAirborneForces) {
        for (const field of ['f5274', 'f5278', 'f527c', 'f5280', 'f5284']) delete fields[field];
      }
      const differences = differingFields(fields, { ...row, contact: +touchedGround, stopped: +stopped });
      if (contact) differences.push(...compareScore(run.result, row));
      assert.equal(differences.length, 0, `first divergence on DOS tick ${row.tick}\n${JSON.stringify(differences)}`);
      assert.equal(run.phase === 'finished', stopped, `finish on DOS tick ${row.tick}`);
    }

    const replay = readReplay(run.exportReplay());
    assert.deepEqual(replay.skiWobble ?? [0, 0], capture.skiWobble);
    selectTerrain(0);
    const playback = createRun(hill, replay.seed, { automaticGate: false, wind: replay.wind, skiWobble: replay.skiWobble });
    let held = 0;
    for (const [index] of rows.entries()) {
      selectTerrain(index);
      const input = replayInput(replay, row.tick - 1, held);
      const [buttons, motionY] = capture.inputs[index];
      assert.equal(input.buttons, buttons, `recorded buttons on tick ${row.tick}`);
      assert.equal(input.dy, motionY, `recorded mouse count on tick ${row.tick}`);
      held = input.buttons;
      playback.step(input);
      assert.deepEqual(playback.state, states[index], `replay state on tick ${row.tick}`);
    }
    assert.deepEqual(playback.result, run.result);
    assert.equal(playback.phase, 'finished');
  });
}
