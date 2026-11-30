import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { defaultHill } from '../web/hills.mjs';
import { createLiveJumpInput } from '../web/live-jump-input.mjs';
import { createRun } from '../web/simulation.mjs';
import { finlandK105 } from './finland-k105.mjs';
import { tickHz } from './fixed-tick-input.mjs';
import { compareLandingTiming } from './landing-timing.mjs';
import { decodeReplay, encodeDosReplayFromFixedTicks } from './replay.mjs';

const fixture = new URL('./fixtures/finland-k105-airflow-cutoff-dos.json.gz', import.meta.url);
const { fields, cases } = JSON.parse(gunzipSync(readFileSync(fixture)));
const referenceHill = { ...defaultHill, geometry: finlandK105 };
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const fallbackAngle = Math.fround(Math.PI / 2);
const airflowFields = {
  air_angle: 'airAngle', air_speed: 'airSpeed', f5274: 'bodyForce', f5278: 'firstForce', f527c: 'secondForce',
  f5280: 'upwardForce', f5284: 'dragForce',
};

const firstAirflowSamples = {
  'positive-outside': [0.00010013580322265625, 1.5707621574401855],
  'positive-inside': [0.00009989738464355469, fallbackAngle],
  'exact-cancellation': [0, fallbackAngle],
  'negative-inside': [-0.00009989738464355469, fallbackAngle],
  'negative-outside': [-0.00010013580322265625, -1.5707621574401855],
};

for (const [name, expectedAirflow] of Object.entries(firstAirflowSamples)) {
  test(`Finland K105 ${name} matches DOS airflow, forces and rollout through full stop`, () => {
    const trace = cases[name];
    const bytes = Buffer.from(trace.replay, 'base64');
    assert.equal(sha256(bytes), trace.replaySha256);
    const replay = decodeReplay(bytes);
    assert.equal(replay.takeoffTick, 91);
    const rows = trace.rows.map(values => Object.fromEntries(fields.map((field, index) => [field, values[index]])));
    const comparison = compareLandingTiming(name, rows);
    assert.equal(comparison.status, 'match', JSON.stringify(comparison.firstDifference));
    assert.equal(comparison.dos.contact.tick, 112);
    assert.equal(comparison.dosContactFlags.fallType, 4);
    assert.equal(comparison.stopTick, 1389);
    assert.equal(comparison.score.total, -129);

    const release = rows[101 - 2];
    const firstAirborneStep = rows[102 - 2];
    assert.equal(rows[100 - 2].airborne, 0);
    assert.equal(release.airborne, 1);
    const relativeX = release.vx - firstAirborneStep.wind_magnitude * Math.cos(firstAirborneStep.wind_angle);
    assert.deepEqual([relativeX, firstAirborneStep.air_angle], expectedAirflow);

    const input = createLiveJumpInput();
    let held = 0;
    for (const row of rows) {
      const { left, right, motionY } = replay.inputAt(row.tick);
      assert.deepEqual([left, right, motionY], [row.left, row.right, row.motion_y], `Replay input on tick ${row.tick}`);
      const buttons = left | (right << 1);
      for (const bit of [1, 2]) {
        if ((held ^ buttons) & bit) input.recordButton((row.tick - 1.5) * 1000 / tickHz, bit, Boolean(buttons & bit));
      }
      held = buttons;
    }
    const run = createRun(referenceHill, replay.wind.seed, { automaticGate: false, wind: replay.wind });
    let airborneSteps = 0;
    input.advanceTo((comparison.stopTick - 1) * 1000 / tickHz, frame => {
      const next = run.step(frame);
      const { tick, motion } = run.state;
      if (run.previous.motion.airborne) {
        airborneSteps++;
        const row = rows[tick - 2];
        for (const [field, key] of Object.entries(airflowFields)) {
          assert.equal(motion[key], row[field], `DOS tick ${tick}, ${key}`);
        }
      }
      return next;
    });
    assert.equal(airborneSteps, 445);
    assert.equal(run.phase, 'finished');
    assert.deepEqual([run.result.contactTick, run.state.tick, run.result.total], [112, 1389, -129]);

    if (name === 'exact-cancellation' || name === 'negative-outside') {
      const { browser } = trace;
      const recording = JSON.stringify(JSON.parse(run.exportReplay()).input);
      assert.equal(browser.live.trusted, true);
      assert.equal(browser.recordingSha256, sha256(recording));
      assert.deepEqual(Buffer.from(browser.dosReplay, 'base64'), bytes);
      assert.deepEqual(Buffer.from(encodeDosReplayFromFixedTicks(recording, replay)), bytes);
      assert.equal(browser.sha256, sha256(JSON.stringify(rows.map(row => browser.fields.map(field => row[field])))));
      const style = rows.slice(run.result.contactTick - 2).map(row => [row.tick, row.p4c5a, row.p4c5f, row.p4c63]);
      assert.equal(browser.rolloutStyleSha256, sha256(JSON.stringify(style)));
    }
  });
}
