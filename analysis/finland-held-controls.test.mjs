import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { createLiveJumpInput } from '../web/live-jump-input.mjs';
import { defaultHill } from '../web/hills.mjs';
import { createRun, readReplay, replayInput } from '../web/simulation.mjs';
import { finlandK105 } from './finland-k105.mjs';
import { tickHz } from './fixed-tick-input.mjs';
import { sampleDosVerticalMotion } from './flight-controls.mjs';
import { compareLandingTiming } from './landing-timing.mjs';
import { encodeDosPracticeReplay } from './practice-replay.mjs';
import { decodeReplay } from './replay.mjs';

const archive = new URL('./fixtures/finland-k105-held-controls-dos.json.gz', import.meta.url);
const { fields, cases } = JSON.parse(gunzipSync(readFileSync(archive)));
const sourceReplay = decodeReplay(readFileSync(new URL('../EXAMPLE.RPL', import.meta.url)));
const referenceHill = { ...defaultHill, geometry: finlandK105 };
const sha256 = input => createHash('sha256').update(input).digest('hex');

function feedControls(input, plan) {
  const withinTick = tick => (tick - 1.5) * 1000 / tickHz;
  let held = 0;
  for (const [tick, buttons] of plan.buttons) {
    for (const bit of [1, 2]) {
      if ((held ^ buttons) & bit) input.recordButton(withinTick(tick), bit, Boolean(buttons & bit));
    }
    held = buttons;
  }
  let direction = 1;
  for (const [tick, delta] of plan.motion) {
    input.recordMove(withinTick(tick), direction, delta);
    direction = -direction;
  }
}

const scenarios = {
  'held-gate': { phases: [[2, 1], [65, 2], [431, 11], [463, 12]], fall: 5, compactDivergenceTick: 85 },
  'held-takeoff': { phases: [[2, 1], [65, 2], [85, 3], [336, 4], [349, 6], [635, 7], [636, 11], [649, 12]],
    fall: 4, compactDivergenceTick: 349 },
  'held-through-contact': { phases: [[2, 1], [65, 2], [85, 3], [336, 4], [349, 6], [633, 11], [646, 12]],
    fall: 4, compactDivergenceTick: 349 },
  'repeat-landing-button': { phases: [[2, 1], [65, 2], [85, 3], [336, 4], [349, 7], [601, 8], [617, 9], [633, 11]],
    fall: 0 },
  'swap-without-neutral': { phases: [[2, 1], [65, 2], [85, 3], [336, 4], [349, 6], [601, 7], [602, 8], [614, 9], [620, 11]],
    fall: 0, compactDivergenceTick: 349 },
};

for (const [name, { phases, fall, compactDivergenceTick }] of Object.entries(scenarios)) {
  test(`Finland K105 ${name} matches DOS through full stop and replays all 70 Hz controls`, () => {
    const trace = cases[name];
    const rows = trace.rows.map(values => Object.fromEntries(fields.map((field, index) => [field, values[index]])));
    const transitions = rows.filter((row, index) => row.phase !== rows[index - 1]?.phase)
      .map(row => [row.tick, row.phase]);
    assert.deepEqual(transitions, phases);
    const comparison = compareLandingTiming(name, rows);
    assert.equal(comparison.status, 'match', JSON.stringify(comparison.firstDifference));
    assert.equal(comparison.dosContactFlags.fallType, fall);
    assert.equal(comparison.stopTick, trace.stop);

    const first = rows[0];
    const wind = { x: first.wind_x, y: first.wind_y, variation: first.wind_scale,
      speed: first.wind_magnitude, angle: first.wind_angle, seed: first.rng };
    const makeRun = options => createRun(referenceHill, wind.seed, { automaticGate: false, wind, ...options });
    const run = makeRun();
    const input = createLiveJumpInput();
    feedControls(input, trace.plan);
    const states = [];
    input.advanceTo((trace.stop - 1) * 1000 / tickHz, (frame, steering, confirm) => {
      const next = run.step(frame, steering, confirm);
      states.push(run.state);
      return next;
    });
    const { distance, contactTick, marks, total, fell } = run.result;
    assert.deepEqual([distance, contactTick, marks, total, fell, run.state.tick],
      [comparison.dos.contact.distance, comparison.dos.contact.tick, comparison.score.marks, comparison.score.total,
        fall > 0, trace.stop]);
    assert.equal(run.phase, 'finished');

    const recording = run.exportReplay();
    const replay = readReplay(recording);
    const playback = makeRun({ wind: replay.wind });
    const motion = new Map(trace.plan.motion);
    const masks = new Map(trace.plan.buttons);
    assert.equal(replay.frames.length, rows.length);
    let held = 0;
    for (const [index, row] of rows.entries()) {
      held = masks.get(row.tick) ?? held;
      const frame = replayInput(replay, index + 1, index ? replay.frames[index - 1].buttons : 0);
      assert.equal(frame.buttons, held, `scheduled buttons on tick ${row.tick}`);
      assert.equal(frame.dy, motion.get(row.tick) ?? 0, `raw motion on tick ${row.tick}`);
      assert.equal(frame.buttons, row.left | (row.right << 1), `DOS buttons on tick ${row.tick}`);
      assert.equal(sampleDosVerticalMotion(frame.dy), row.motion_y, `DOS motion on tick ${row.tick}`);
      playback.step(frame);
      assert.deepEqual(playback.state, states[index], `replay state on tick ${row.tick}`);
    }
    assert.deepEqual(playback.result, run.result);
    assert.equal(playback.phase, 'finished');

    const fixedTickJSON = JSON.stringify(JSON.parse(recording).input);
    const { browser } = trace;
    assert.equal(browser.live.trusted, true);
    assert.equal(browser.recordingSha256, sha256(fixedTickJSON));
    assert.equal(browser.sha256, sha256(JSON.stringify(rows.map(row => browser.fields.map(field => row[field])))));
    const rolloutStyle = rows.slice(contactTick - 2).map(row => [row.tick, row.p4c5a, row.p4c5f, row.p4c63]);
    assert.equal(browser.rolloutStyleSha256, sha256(JSON.stringify(rolloutStyle)));
    const compactExport = () => encodeDosPracticeReplay(fixedTickJSON, { ...sourceReplay, wind });
    if (compactDivergenceTick) {
      assert.throws(compactExport, { message: `DOS replay changes phase at tick ${compactDivergenceTick}` });
    } else {
      const bytes = compactExport();
      assert.deepEqual(Buffer.from(bytes), Buffer.from(browser.dosReplay, 'base64'));
      const { compactPlayback } = trace;
      assert.equal(compactPlayback.ticks, rows.length);
      assert.equal(compactPlayback.replaySha256, sha256(bytes));
      assert.deepEqual(compactPlayback.fields, fields.filter(field => !['left', 'right', 'motion_y'].includes(field)));
      assert.equal(compactPlayback.valuesSha256,
        sha256(JSON.stringify(rows.map(row => compactPlayback.fields.map(field => row[field])))));
    }
  });
}
