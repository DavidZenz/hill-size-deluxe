import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { initializeCpuControls, sampleCpuControls } from './cpu-controls.mjs';
import { finlandK105 } from './finland-k105.mjs';
import { advanceFlightStyle, evaluateJumpJudging, jumpPoints } from './jump-judging.mjs';
import { createSkiJump, stepSkiJump } from './ski-jump.mjs';
import { startSkiRollout, stepSkiRollout } from './ski-rollout.mjs';

const fixture = JSON.parse(gunzipSync(readFileSync(new URL('./fixtures/finland-k105-cpu-dos.json.gz', import.meta.url))));
const crossHill = JSON.parse(gunzipSync(readFileSync(new URL('./fixtures/cross-hill-cpu-dos.json.gz', import.meta.url))));
const controllerKeys = [
  'takeoffLeft', 'takeoffRight', 'steeringDelay', 'steeringWindow', 'steeringRemaining', 'targetPose',
  'landingThreshold', 'landingWidth', 'canAdjustLanding', 'mistimedLanding',
];

function nativeRows(recording) {
  return recording.rows.map(row => Object.fromEntries(recording.columns.map((name, index) => [name, row[index]])));
}

function observedController(row) {
  return Object.fromEntries(controllerKeys.map(key => [
    key, key === 'canAdjustLanding' || key === 'mistimedLanding' ? Boolean(row[key]) : row[key],
  ]));
}

function compareInput(sample, row) {
  assert.deepEqual([Number(sample.left), Number(sample.right), sample.motionY, sample.sampledSeed],
    [row.left, row.right, row.dy, row.seedAfterInput], `input on tick ${row.tick}`);
  assert.deepEqual(sample.controller, observedController(row), `controller state on tick ${row.tick}`);
}

for (const recording of fixture.recordings) {
  test(`DOS CPU ${recording.id} matches initialized thresholds and every observed input`, () => {
    const rows = nativeRows(recording);
    const initial = initializeCpuControls(recording.profile, fixture.kPoint, recording.seedBeforeInit);
    assert.deepEqual(initial.controller, observedController(rows[0]));
    assert.equal(initial.seed, rows[0].seedBeforeInput);
    let controller = initial.controller;
    for (const row of rows) {
      const sample = sampleCpuControls(controller, {
        tick: row.tick, phase: row.phase, motion: row, pose: row.pose, landingOffset: row.landingOffset,
        course: finlandK105, wind: { seed: row.seedBeforeInput },
      });
      compareInput(sample, row);
      controller = sample.controller;
    }
  });

  if (!recording.initialWind) continue;
  test(`DOS CPU ${recording.id} reproduces its jump through full stop`, () => {
    const observed = nativeRows(recording);
    const rows = new Map(observed.map(row => [row.tick, row]));
    const initial = initializeCpuControls(recording.profile, fixture.kPoint, recording.seedBeforeInit);
    let controller = initial.controller;
    let jump = createSkiJump({ ...recording.initialWind, seed: initial.seed }, finlandK105);
    let flight = { cost: 0, airSeconds: 0, prepSeconds: 0 };
    let compared = 0;
    const last = observed.at(-1);

    function compareMotion(state, row) {
      for (const name of ['x', 'height', 'velocityX', 'velocityDown', 'speed']) {
        assert.equal(state.motion[name], row[name], `${name} on tick ${state.tick}`);
      }
      assert.equal(state.wind.x, row.windX, `wind X on tick ${state.tick}`);
      assert.equal(state.wind.y, row.windY, `wind Y on tick ${state.tick}`);
      compared++;
    }

    while (!jump.finished && jump.tick < last.tick) {
      const previous = jump;
      jump = stepSkiJump(jump, state => {
        const input = sampleCpuControls(controller, state);
        controller = input.controller;
        const row = rows.get(state.tick);
        if (row) {
          compareMotion(state, row);
          compareInput(input, row);
          assert.equal(state.phase, row.phase, `phase on tick ${state.tick}`);
          assert.equal(state.pose, row.pose, `pose on tick ${state.tick}`);
          assert.equal(state.animation.firstSurfaceAngle, row.angle1, `first ski on tick ${state.tick}`);
          assert.equal(state.animation.secondSurfaceAngle, row.angle2, `second ski on tick ${state.tick}`);
          assert.equal(state.animation.bodyScale, row.bodyScale, `body scale on tick ${state.tick}`);
          assert.equal(state.wind.seed, row.seedBeforeInput, `RNG on tick ${state.tick}`);
        }
        return input;
      });
      flight = advanceFlightStyle(flight, previous, jump.motion);
    }

    assert.ok(jump.finished && jump.motion.touchedGround);
    assert.equal(jump.tick, observed.find(row => row.phase >= 11).tick - 1);
    const score = evaluateJumpJudging(jump, flight);
    if (recording.result) {
      assert.deepEqual([jump.result.distance, jump.result.scoringDistance, score.total, score.marks, score.counted],
        [recording.result.distance, recording.result.scoringDistance, recording.result.score,
          recording.result.marks, recording.result.counted]);
    }
    let rollout = startSkiRollout(jump, score.postResultSeed, { ...flight, cost: score.flightDeduction });
    while (rollout.status !== 'stopped' && rollout.tick < last.tick) {
      rollout = stepSkiRollout(rollout);
      const row = rows.get(rollout.tick);
      if (row) compareMotion(rollout, row);
    }
    assert.equal(rollout.status, 'stopped');
    assert.equal(rollout.tick, last.tick);
    assert.equal(compared, observed.length);
  });
}

for (const recording of crossHill.recordings) {
  test(`DOS CPU ${recording.id} matches every controller sample through full stop`, () => {
    const rows = nativeRows({ ...recording, columns: crossHill.columns });
    const initial = initializeCpuControls(recording.profile, recording.kPoint, recording.seedBeforeInit);
    assert.deepEqual(initial.controller, observedController(rows[0]));
    assert.equal(initial.seed, rows[0].seedBeforeInput);
    let controller = initial.controller;
    for (const [index, row] of rows.entries()) {
      assert.equal(row.tick, index + 2);
      let checkedAngle = false;
      function terrainSample(x, expectedX, value) {
        assert.equal(x, expectedX, `terrain coordinate on tick ${row.tick}`);
        assert.ok(Number.isFinite(value), `missing terrain sample on tick ${row.tick}`);
        return value;
      }
      const course = {
        takeoffX: recording.takeoffX,
        landingHeight: x => terrainSample(x, row.x, row.ground),
        landingSlope: x => terrainSample(x, row.x, row.slope),
        surfaceAngle(x) {
          checkedAngle = true;
          return terrainSample(x, Math.fround(row.x + 5), row.angle);
        },
      };
      const sample = sampleCpuControls(controller, {
        tick: row.tick, phase: row.phase, motion: row, pose: row.pose, landingOffset: row.landingOffset,
        course, wind: { seed: row.seedBeforeInput },
      });
      assert.equal(checkedAngle, Number.isFinite(row.angle), `impact prediction on tick ${row.tick}`);
      compareInput(sample, row);
      controller = sample.controller;
    }
    assert.equal(rows.find(row => row.phase >= 11).tick - 1, recording.contact);
    assert.equal(rows.at(-1).tick, recording.stop);
    assert.ok(rows.at(-1).speed <= 0.01);
    const { scoringDistance, marks, counted, score } = recording.result;
    assert.equal(jumpPoints(recording.kPoint, scoringDistance, marks.filter((_, index) => counted[index])), score);
  });
}
