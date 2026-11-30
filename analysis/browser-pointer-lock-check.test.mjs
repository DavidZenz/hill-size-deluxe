import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { createLiveJumpInput } from '../web/live-jump-input.mjs';
import { comparePracticeRollout } from './finland-live-compare.mjs';
import { createFixedTickInput, decodeFixedTickReplay } from './fixed-tick-input.mjs';
import { compareGateTiming } from './gate-timing.mjs';
import { encodeDosPracticeReplay } from './practice-replay.mjs';
import { decodeReplay, encodeDosReplayFromFixedTicks } from './replay.mjs';
import { decodeMeasuredSlopes } from './verify-recorded-jump.mjs';

const fixture = new URL('./fixtures/finland-k105-pointer-lock-dos.json.gz', import.meta.url);
const boundaryFixture = new URL('./fixtures/finland-k105-tick-boundary-dos.json.gz', import.meta.url);
const mainThreadStallFixture = new URL('./fixtures/finland-k105-main-thread-stall.json', import.meta.url);
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

function assertBrowserRollout(name, rows, browser) {
  const result = comparePracticeRollout(name, rows);
  assert.equal(result.status, 'match', JSON.stringify(result.firstDifference));
  assert.equal(result.dos.contact.tick, browser.contact);
  assert.equal(result.dos.contact.distance, browser.distance);
  assert.equal(result.dosContactFlags.fallType, browser.fall);
  assert.equal(result.stopTick, browser.stop);
  assert.deepEqual(result.score.marks, browser.marks);
  assert.equal(result.score.total, browser.points);
  const trajectory = rows.map(row => browser.fields.map(field => row[field]));
  assert.equal(sha256(JSON.stringify(trajectory)), browser.sha256);
}

test('Chromium preserves buttons pressed and released inside one tick while DOS samples the final mask', () => {
  const fixture = new URL('./fixtures/finland-k105-subtick-buttons-dos.json.gz', import.meta.url);
  const { scenario, recording, runs, nativeReplay, liveSampleCounts, playbackSampleCounts, columns, samples,
    plan, liveDispatches, distanceEvidence, instrumented } = JSON.parse(gunzipSync(readFileSync(fixture)));
  const json = JSON.stringify(recording);
  const { frames, tickHz } = decodeFixedTickReplay(json);
  const bytes = Buffer.from(nativeReplay, 'base64');
  assert.deepEqual(Buffer.from(encodeDosPracticeReplay(json, scenario.initial)), bytes);
  assert.equal(liveSampleCounts.length, 2);
  assert.equal(playbackSampleCounts.length, 2);
  assert.equal(samples.length, frames.length);
  for (const { events } of liveDispatches) {
    assert.deepEqual(events.map(({ afterObservedTick, button, down }) => [afterObservedTick + 1, button, down]),
      plan.transitions);
  }

  const sequences = [[65, [1, 0]], [335, [2, 0]], [336, [2, 3]], [342, [1, 3]],
    [349, [2, 0, 2, 0]], [600, [1, 3, 2, 0]]];
  for (const [tick, changes] of sequences) {
    assert.deepEqual(frames[tick - 2].buttonChanges, changes, `browser edges on DOS tick ${tick}`);
  }
  assert.equal(runs.length, 3);
  for (const [index, run] of runs.entries()) {
    assert.equal(run.recordingSha256, sha256(json));
    assert.equal(run.replaySha256, sha256(bytes));
    assert.equal(run.live.trusted, true);
    assert.deepEqual(run.buttonSequences.map(({ tick, events }) => [tick, events.map(event => event.buttons)]), sequences);
    for (const { tick, events } of run.buttonSequences) {
      for (const event of events) {
        assert.ok(event.withinTickMs > 0 && event.withinTickMs <= 1000 / tickHz);
        assert.ok(event.processedThrough < tick);
        if (index > 0 && [335, 336, 342, 600].includes(tick)) assert.ok(event.deliveredAfterTickMs > 0);
      }
    }
  }

  const { startTick, takeoffTick, landingLeftTick, landingRightTick, inputAt } = decodeReplay(bytes);
  assert.deepEqual([startTick, takeoffTick, landingLeftTick, landingRightTick], [68, 336, 0, 0]);
  assert.equal(runs[0].contact, 617);
  assert.equal(distanceEvidence.tick, instrumented.contact);
  assert.equal(instrumented.contact, runs[0].contact);
  assert.equal(instrumented.stop, runs[0].stop);
  assert.equal(decodeMeasuredSlopes(distanceEvidence).length, instrumented.midpointSamples);
  assert.deepEqual([frames[630 - 2].buttons, frames[642 - 2].buttons], [1, 2]);
  const rows = samples.map(row => Object.fromEntries(columns.map((column, index) => [column, row[index]])));
  const sampledTicks = [65, 68, 335, 336, 342, 349, 600];
  assert.deepEqual(sampledTicks.map(tick => {
    const { phase, left, right } = rows[tick - 2];
    return [phase, left | (right << 1)];
  }), [[1, 0], [2, 1], [3, 0], [4, 3], [4, 3], [5, 0], [7, 0]]);
  for (const [index, { tick, left, right, motion_y }] of rows.entries()) {
    assert.equal(frames[index].tick + 1, tick);
    assert.equal(frames[index].buttons, left | (right << 1), `DOS buttons on tick ${tick}`);
    assert.equal(frames[index].dy, motion_y);
    const replayInput = tick <= runs[0].contact ? { left, right, motionY: motion_y } : { left: 0, right: 0, motionY: 0 };
    assert.deepEqual(inputAt(tick), replayInput);
  }
  for (const run of runs) assertBrowserRollout('same-tick Chromium button edges', rows, run);
});

test('trusted Chrome recording exports the same sampled input and trajectory as DOS through full stop', () => {
  const { browser, evidence, recording, columns, samples } = JSON.parse(gunzipSync(readFileSync(fixture)));
  const rows = samples.map(row => Object.fromEntries(columns.map((column, index) => [column, row[index]])));
  const json = JSON.stringify(recording);
  const { frames } = decodeFixedTickReplay(json);
  const original = decodeReplay(readFileSync(new URL('../EXAMPLE.RPL', import.meta.url)));
  const dosReplay = encodeDosReplayFromFixedTicks(json, { ...original, distanceText: browser.distance.toFixed(2) });
  assert.equal(sha256(dosReplay), evidence.replaySha256);
  assert.equal(rows.length, browser.ticks);
  assert.equal(frames.length, rows.length);
  for (const [index, row] of rows.entries()) {
    const frame = frames[index];
    assert.equal(frame.tick + 1, row.tick);
    assert.equal(frame.buttons, row.left | (row.right << 1), `buttons at DOS tick ${row.tick}`);
    assert.equal(frame.dy, row.motion_y, `vertical movement at DOS tick ${row.tick}`);
  }
  assert.equal(frames[408].dy, 2);
  assert.equal(frames[408].dy - original.inputAt(410).motionY, 1);

  assertBrowserRollout('trusted browser input', rows, browser);
});

test('Chromium clock timestamps preserve the planned inputs and the fresh DOS rollout', () => {
  const path = new URL('./fixtures/finland-k105-browser-clock-dos.json.gz', import.meta.url);
  const { trials, trace, missed } = JSON.parse(gunzipSync(readFileSync(path)));
  const { recording, columns, samples } = JSON.parse(gunzipSync(readFileSync(fixture)));
  const json = JSON.stringify(recording);
  const { frames, tickHz } = decodeFixedTickReplay(json);
  assert.equal(trace.recordingSha256, sha256(json));
  assert.equal(trace.sampleDigest, sha256(JSON.stringify(samples)));
  assert.equal(trace.captureProfiles.length, 2);
  assert.equal(trace.captureTicks, frames.length);
  assert.equal(trace.fields, columns.length);

  const transitionTypes = { mouseMoved: 'mousemove', mousePressed: 'mousedown', mouseReleased: 'mouseup' };
  function recordEvent(input, event) {
    if (event.type === 'mousemove') input.recordMove(event.timestampMs, 0, event.dy);
    else input.recordButton(event.timestampMs, event.button === 0 ? 1 : 2, event.type === 'mousedown');
  }
  const effectiveInput = ({ tick, dy, buttons, buttonChanges }) => ({ tick, dy, buttons, buttonChanges });
  assert.equal(trials.length, 2);
  const rows = samples.map(row => Object.fromEntries(columns.map((field, index) => [field, row[index]])));
  for (const run of trials) {
    const { dispatches, browserEvents } = run.clock;
    const input = createLiveJumpInput();
    const rebuiltFrames = [];
    const collectFrame = frame => { rebuiltFrames.push(frame); };
    assert.equal(dispatches.length, 33);
    assert.equal(browserEvents.length, dispatches.length);
    let delayedDelivery = 0;
    for (const [index, event] of browserEvents.entries()) {
      const dispatched = dispatches[index];
      const from = (dispatched.tick - 2) * 1000 / tickHz;
      const to = (dispatched.tick - 1) * 1000 / tickHz;
      assert.equal(event.type, transitionTypes[dispatched.type]);
      assert.equal(event.trusted, true);
      assert.ok(event.timestampMs > from && event.timestampMs <= to, `timestamp for DOS tick ${dispatched.tick}`);
      assert.ok(event.processedThrough < dispatched.tick);
      assert.ok(event.deliveryMs >= event.timestampMs);
      if (event.deliveryMs > to) delayedDelivery++;
      input.advanceTo((event.processedThrough - 1) * 1000 / tickHz, collectFrame);
      recordEvent(input, event);
    }
    assert.ok(delayedDelivery > 0);
    input.advanceTo(frames.length * 1000 / tickHz, collectFrame);
    const rebuilt = JSON.stringify({ version: 1, tickHz, frames: rebuiltFrames });
    assert.deepEqual(decodeFixedTickReplay(rebuilt).frames.map(effectiveInput), frames.map(effectiveInput));
    const original = decodeReplay(readFileSync(new URL('../EXAMPLE.RPL', import.meta.url)));
    const replay = encodeDosReplayFromFixedTicks(rebuilt, { ...original, distanceText: run.distance.toFixed(2) });
    assert.equal(sha256(replay), trace.replaySha256);
    assert.equal(run.replaySha256, trace.replaySha256);
    assertBrowserRollout('Chromium clock rollout', rows, run);
  }

  assert.equal(missed.tick, 65);
  assert.equal(missed.expected.mask, 1);
  assert.equal(missed.observed.buttons, 0);
  const press = missed.nearby.find(event => event.type === 'mousedown');
  assert.ok(press.timestampMs > missed.tickEndMs);
  const late = createFixedTickInput(0);
  for (const event of missed.nearby) recordEvent(late, event);
  const final = late.advanceTo((missed.tick - 1) * 1000 / tickHz).at(-1);
  assert.equal(final.tick + 1, missed.tick);
  assert.equal(final.buttons, 0);
  assert.equal(late.advanceTo(missed.tick * 1000 / tickHz).at(-1).buttons, 1);
});

test('trusted input just before and after a tick boundary exports the same controls and jump to DOS', () => {
  const { browser, evidence, scenario, recording, columns, samples } =
    JSON.parse(gunzipSync(readFileSync(boundaryFixture)));
  const json = JSON.stringify(recording);
  const { frames } = decodeFixedTickReplay(json);
  const bytes = encodeDosReplayFromFixedTicks(json, {
    ...scenario.initial, distanceText: browser.distance.toFixed(2), sampleLiveMouse: true,
  });
  assert.equal(sha256(bytes), evidence.replaySha256);
  assert.equal(evidence.chrome.length, 2);
  for (const { edges } of evidence.chrome) {
    const expected = [
      [336, 'end', 'mousedown', { button: 0 }],
      [337, 'start', 'mousedown', { button: 2 }],
      [410, 'end', 'mousemove', { dy: 2 }],
      [411, 'start', 'mousemove', { dy: -1 }],
    ];
    assert.equal(edges.length, expected.length);
    for (const [index, [tick, edge, type, values]] of expected.entries()) {
      const observed = edges[index];
      assert.equal(observed.tick, tick);
      assert.equal(observed.edge, edge);
      assert.equal(observed.events.length, 1);
      const event = observed.events[0];
      assert.equal(event.trusted, true);
      assert.equal(event.type, type);
      for (const [field, value] of Object.entries(values)) assert.equal(event[field], value);
      const distance = edge === 'end' ? -event.deltaMs : event.deltaMs;
      assert.ok(distance > 0 && distance <= 0.5, `DOS tick ${tick}, event distance ${distance} ms`);
    }
  }
  assert.deepEqual([frames[334].buttonChanges, frames[335].buttonChanges], [[1], [3]]);
  assert.deepEqual([frames[408].dy, frames[409].dy], [2, -1]);

  const rows = samples.map(row => Object.fromEntries(columns.map((column, index) => [column, row[index]])));
  const { inputAt } = decodeReplay(bytes);
  assert.equal(rows.length, browser.ticks);
  assert.equal(rows.length, frames.length);
  for (const [index, row] of rows.entries()) {
    const { tick, left, right, motion_y } = row;
    assert.deepEqual(inputAt(tick), { left, right, motionY: motion_y }, `DOS tick ${tick}`);
    assert.equal(frames[index].buttons, left | (right << 1));
    assert.equal(frames[index].dy, motion_y);
  }
  assertBrowserRollout('trusted browser input near a tick boundary', rows, browser);
});

test('Chromium holds boundary input for its original ticks while animation frames are deferred', () => {
  const path = new URL('./fixtures/finland-k105-deferred-frames.json', import.meta.url);
  const { frameStalls, browser: runs, dos } = JSON.parse(readFileSync(path));
  const reference = JSON.parse(gunzipSync(readFileSync(boundaryFixture)));
  assert.equal(runs.length, 2);
  assert.equal(dos.executableSha256, reference.evidence.dosSha256);
  assert.equal(dos.replaySha256, reference.evidence.replaySha256);
  assert.equal(dos.trajectorySha256, reference.browser.sha256);
  assert.equal(dos.ticks, reference.samples.length);
  assert.equal(dos.fieldsCompared, reference.columns.length);
  assert.equal(dos.rowsPerCapture.length, 2);
  assert.ok(dos.rowsPerCapture.every(ticks => ticks > 0 && ticks <= dos.ticks));
  for (const run of runs) {
    assert.equal(run.replaySha256, dos.replaySha256);
    assert.equal(run.sha256, dos.trajectorySha256);
    for (const field of ['ticks', 'contact', 'stop', 'distance', 'fall', 'marks', 'points']) {
      assert.deepEqual(run[field], reference.browser[field]);
    }
    assert.deepEqual(run.stalls.map(({ first, last }) => [first, last]), frameStalls);
    for (const { first, last, skipped, catchUp: [resumedAt, caughtUpThrough] } of run.stalls) {
      assert.ok(skipped > 0);
      assert.ok(resumedAt <= first && caughtUpThrough >= last);
    }
    assert.deepEqual(run.edges.map(({ tick, edge }) => [tick, edge]),
      [[336, 'end'], [337, 'start'], [410, 'end'], [411, 'start']]);
    for (const { tick, edge, events } of run.edges) {
      assert.equal(events.length, 1);
      const [event] = events;
      assert.equal(event.trusted, true);
      assert.ok(event.deliveredAfterBoundaryMs > 0);
      assert.ok(event.processedThrough < tick);
      assert.ok(edge === 'end' ? event.deltaMs < 0 : event.deltaMs > 0);
    }
  }
});

test('Chromium retains both raw movement samples during a main-thread stall', () => {
  const { scenario, executableSha256, before, after } = JSON.parse(readFileSync(mainThreadStallFixture));
  const reference = JSON.parse(gunzipSync(readFileSync(boundaryFixture)));
  assert.equal(executableSha256, reference.evidence.dosSha256);
  assert.deepEqual(before.inputDifferences, [
    { tick: 410, expectedY: 2, observedY: 0 },
    { tick: 411, expectedY: -1, observedY: 1 },
  ]);
  const [raw, legacy] = before.batch;
  assert.deepEqual([raw.type, raw.dy, legacy.type, legacy.dy], ['pointermove', 1, 'mousemove', 1]);
  assert.deepEqual(raw.coalesced.map(sample => sample.dy), [2, -1]);
  assert.equal(before.distance.toFixed(2), '105.87');
  assert.equal(before.ticks, reference.samples.length);
  assert.notEqual(before.trajectorySha256, reference.browser.sha256);
  assert.equal(after.dos.trajectorySha256, reference.browser.sha256);
  assert.equal(after.dos.replaySha256, reference.evidence.replaySha256);
  assert.equal(after.dos.fieldsCompared, reference.columns.length);
  assert.equal(after.dos.ticks, reference.samples.length);

  assert.equal(after.browser.length, 2);
  for (const run of after.browser) {
    assert.equal(run.replaySha256, after.dos.replaySha256);
    assert.equal(run.sha256, after.dos.trajectorySha256);
    assert.deepEqual(run.stalls.map(({ first, last }) => [first, last]), scenario.frameStalls);
    assert.ok(run.stalls.every(({ started, ended }) => ended - started >= 100));
    assert.equal(run.distance, reference.browser.distance);
    assert.deepEqual(run.marks, reference.browser.marks);
    assert.equal(run.stop, reference.browser.stop);
    const moves = run.edges.flatMap(({ tick, events }) =>
      events.filter(event => event.type === 'pointermove').map(event => ({ tick, ...event })));
    assert.deepEqual(moves.map(({ tick, dy }) => [tick, dy]), [[410, 2], [411, -1]]);
    for (const event of moves) {
      assert.equal(event.trusted, true);
      assert.equal(event.coalesced, 2);
      assert.ok(event.deliveredAfterBoundaryMs > 60);
      assert.ok(event.processedThrough < event.tick);
    }
  }
});

const coalescedSaturationFixture = new URL('./fixtures/finland-k105-coalesced-saturation-dos.json.gz', import.meta.url);
const { cases: coalescedSaturation } = JSON.parse(gunzipSync(readFileSync(coalescedSaturationFixture)));
for (const [name, lastCount, batchSize, distance, contact, stop] of [
  ['nonzero', -2, 9, 61.35, 573, 1246],
  ['zero', 6, 10, 69.41, 597, 1224],
]) {
  test(`Chromium preserves saturated 70 Hz input in a ${name} coalesced movement batch`, () => {
    const { scenario, recording, browser, dos, fields, samples } = coalescedSaturation[name];
    const replayJson = JSON.stringify(recording);
    const { frames } = decodeFixedTickReplay(replayJson);
    const input = frames.slice(408, 412);
    assert.deepEqual(input.map(frame => frame.dy), [130, -150, 14, lastCount]);
    if (name === 'zero') {
      assert.equal(input.reduce((sum, frame) => sum + frame.dx, 0), 0);
      assert.equal(input.reduce((sum, frame) => sum + frame.dy, 0), 0);
    }
    const direct = decodeReplay(encodeDosReplayFromFixedTicks(replayJson, {
      ...scenario.initial, distanceText: distance.toFixed(2), sampleLiveMouse: true,
    }));
    assert.equal(frames[649 - 2].dy, 1);
    assert.equal(direct.inputAt(649).motionY, 1);
    const bytes = encodeDosPracticeReplay(replayJson, scenario.initial);
    assert.equal(sha256(bytes), dos.replaySha256);
    const { inputAt, motionEndTick } = decodeReplay(bytes);
    assert.equal(motionEndTick, contact);
    assert.equal(inputAt(649).motionY, 0);
    assert.deepEqual([410, 411, 412, 413].map(tick => inputAt(tick).motionY), [127, -128, 14, lastCount]);

    assert.equal(browser.length, 3);
    const [normal, ...stalled] = browser;
    assert.equal(normal.stalls, undefined);
    for (const run of browser) {
      assert.equal(run.live.trusted, true);
      assert.equal(run.replaySha256, dos.replaySha256);
      assert.equal(run.sha256, dos.trajectorySha256);
      assert.equal(run.stop, stop);
      assert.equal(run.contact, contact);
      assert.equal(run.distance, Math.fround(distance));
    }
    const controls = scenario.controls.filter(({ tick }) => tick >= 410 && tick <= 413);
    for (const run of stalled) {
      assert.deepEqual(run.stalls.map(({ first, last }) => [first, last]), [[408, 415]]);
      assert.ok(run.stalls[0].ended - run.stalls[0].started >= 100);
      const movement = run.edges.flatMap(({ tick, events }) =>
        events.filter(event => event.type === 'pointermove').map(event => ({ tick, ...event })));
      assert.equal(movement.length, batchSize);
      assert.deepEqual(movement.map(({ tick, dy }) => [tick, dy]),
        controls.flatMap(({ tick, verticalDeltas }) => verticalDeltas.map(dy => [tick, dy])));
      for (const event of movement) {
        assert.equal(event.coalesced, batchSize);
        assert.equal(event.trusted, true);
        assert.ok(event.deliveredAfterBoundaryMs > 40);
        assert.ok(event.processedThrough < event.tick);
      }
    }
    const rows = samples.map(row => Object.fromEntries(fields.map((field, index) => [field, row[index]])));
    assert.equal(rows.length, stop - 1);
    assert.equal(dos.ticks, rows.length);
    assert.equal(dos.captureCounts.length, 2);
    for (const { tick, left, right, motion_y } of rows) {
      assert.deepEqual(inputAt(tick), { left, right, motionY: motion_y });
    }
    assertBrowserRollout(name + ' coalesced batch', rows, normal);
  });
}

test('saturated live mouse input matches Chrome and DOS Replay Studio through full stop', () => {
  const path = new URL('./fixtures/finland-k105-live-mouse-dos.json.gz', import.meta.url);
  const { browser, evidence, scenario, recording, live, playback } = JSON.parse(gunzipSync(readFileSync(path)));
  const { after: { saturated } } = JSON.parse(readFileSync(mainThreadStallFixture));
  assert.equal(saturated.replaySha256, evidence.replay);
  assert.equal(saturated.trajectorySha256, browser.sha256);
  const json = JSON.stringify(recording);
  const { frames } = decodeFixedTickReplay(json);
  const bytes = encodeDosReplayFromFixedTicks(json, {
    ...scenario.initial, distanceText: browser.distance.toFixed(2), sampleLiveMouse: true,
  });
  assert.equal(sha256(bytes), evidence.replay);
  const replay = decodeReplay(bytes);
  assert.equal(replay.snow, 229);
  for (const { tick, verticalDeltas, sampledY } of scenario.controls) {
    assert.equal(frames[tick - 2].dy, verticalDeltas.reduce((sum, dy) => sum + dy, 0));
    assert.equal(replay.inputAt(tick).motionY, sampledY);
  }
  assert.equal(frames[390 - 2].dy, 200);
  assert.equal(frames[405 - 2].dy, -300);
  assert.deepEqual([replay.inputAt(390).motionY, replay.inputAt(405).motionY, replay.inputAt(410).motionY],
    [127, -128, 10]);

  for (const [name, { columns, samples }] of [['DOS Practice', live], ['DOS Replay Studio', playback]]) {
    const rows = samples.map(row => Object.fromEntries(columns.map((column, index) => [column, row[index]])));
    assert.equal(rows.length, browser.ticks);
    for (const { tick, left, right, motion_y } of rows) {
      assert.deepEqual(replay.inputAt(tick), { left, right, motionY: motion_y });
    }
    assertBrowserRollout(name, rows, browser);
  }
});

const heldReplayFixture = new URL('./fixtures/finland-k105-held-replay-dos.json.gz', import.meta.url);
const heldReplay = JSON.parse(gunzipSync(readFileSync(heldReplayFixture)));

test('held Chromium controls export the native DOS replay and match through full stop', () => {
  const { browser, evidence, scenario, recording, columns, playback, liveButtons } = heldReplay;
  const json = JSON.stringify(recording);
  assert.throws(() => encodeDosReplayFromFixedTicks(json, scenario.initial), /Unrepresentable left button at DOS tick 67/);
  const bytes = encodeDosPracticeReplay(json, scenario.initial);
  assert.equal(sha256(bytes), evidence.nativeReplaySha256);
  assert.equal(sha256(bytes), evidence.chromeReplaySha256);
  assert.equal(browser.live.trusted, true);
  assert.deepEqual(evidence.playbackTicks, [browser.ticks, browser.ticks]);
  assert.equal(evidence.liveTicks, browser.ticks);

  const replay = decodeReplay(bytes);
  const { frames } = decodeFixedTickReplay(json);
  assert.equal(replay.startTick, 65);
  assert.equal(replay.takeoffTick, 336);
  assert.equal(replay.motionStartTick, 349);
  assert.equal(replay.landingRightTick, 500);
  assert.equal(replay.landingLeftTick, 521);
  assert.equal(replay.motionEndTick, 563);
  assert.deepEqual(frames[349 - 2].buttonChanges, [2, 0]);
  assert.deepEqual([frames[336 - 2].buttons, frames[501 - 2].buttons], [2, 2]);
  assert.deepEqual([replay.inputAt(336), replay.inputAt(501)], [
    { left: 1, right: 0, motionY: 0 }, { left: 0, right: 0, motionY: 0 },
  ]);

  const samples = playback.map(row => Object.fromEntries(columns.map((column, index) => [column, row[index]])));
  assert.equal(samples.length, frames.length);
  assert.deepEqual(frames.map(frame => frame.buttons), liveButtons);
  for (const { tick, left, right, motion_y } of samples) {
    assert.deepEqual(replay.inputAt(tick), { left, right, motionY: motion_y }, `DOS tick ${tick}`);
  }
  assertBrowserRollout('DOS Replay Studio with held-input export', samples, browser);
  assertBrowserRollout('live DOS Practice with held buttons', samples.map((row, index) => ({
    ...row, left: liveButtons[index] & 1, right: liveButtons[index] >> 1,
  })), browser);
});

test('practice export rejects the first changed gate phase for a long hold', () => {
  const { evidence, scenario, lateRecording, lateGate, columns, playback } = heldReplay;
  assert.equal(evidence.nativeReplaySha256, evidence.lateGateReplaySha256);
  assert.equal(evidence.lateGateTicks, playback.length);
  const phaseColumn = columns.indexOf('phase');
  const counterColumn = columns.indexOf('p5d1c');
  const phaseDiffs = lateGate.filter(({ tick, phase }) => playback[tick - 2][phaseColumn] !== phase);
  assert.deepEqual(phaseDiffs.map(({ tick }) => tick), Array.from({ length: 15 }, (_, index) => index + 85));
  assert.equal(lateGate.find(({ tick }) => tick === 100).phase, 3);
  assert.ok(lateGate.at(-1).startSteps > playback.at(-1)[counterColumn]);
  assert.throws(() => encodeDosPracticeReplay(JSON.stringify(lateRecording), scenario.initial), {
    message: 'DOS replay changes phase at tick 85',
  });
});

const rolloutInputFixture = new URL('./fixtures/finland-k105-rollout-input-dos.json.gz', import.meta.url);
for (const [name, testCase] of Object.entries(JSON.parse(gunzipSync(readFileSync(rolloutInputFixture))).cases)) {
  test(`Finland ${name} keeps raw rollout controls and exports the matching native trajectory`, () => {
    const { browser, scenario, recording, columns, samples, liveControls, evidence } = testCase;
    const json = JSON.stringify(recording);
    const bytes = encodeDosPracticeReplay(json, scenario.initial);
    const replay = decodeReplay(bytes);
    assert.equal(sha256(bytes), evidence.nativeReplaySha256);
    assert.equal(sha256(bytes), browser.replaySha256);
    assert.equal(replay.motionEndTick, browser.contact);
    assert.equal(browser.live.trusted, true);
    assert.equal(browser.fall, name === 'clean' ? 0 : 4);

    const playback = samples.map(row => Object.fromEntries(columns.map((field, i) => [field, row[i]])));
    const live = playback.map((row, i) => {
      const [left, right, motion_y] = liveControls[i];
      assert.equal(recording.frames[i].buttons, left | (right << 1));
      assert.equal(recording.frames[i].dy, motion_y);
      assert.deepEqual(replay.inputAt(row.tick), { left: row.left, right: row.right, motionY: row.motion_y });
      if (row.tick > browser.contact) assert.deepEqual([row.left, row.right, row.motion_y], [0, 0, 0]);
      return { ...row, left, right, motion_y };
    });
    const active = live.filter(row => row.tick > browser.contact && (row.left || row.right || row.motion_y));
    assert.equal(active.length, name === 'clean' ? 22 : 24);
    assert.ok(active.some(row => row.left && row.right));
    const movement = active.filter(row => row.motion_y);
    assert.deepEqual(movement.map(row => row.motion_y), name === 'clean' ? [127, -128, 60] : [127, -128, 40]);
    assert.ok(movement.every(row => row.airborne === Number(name === 'fall')));
    assertBrowserRollout(name + ' with post-contact input in DOS Practice', live, browser);
    assertBrowserRollout(name + ' in DOS Replay Studio', playback, browser);
  });
}

const replayEdgeFixture = new URL('./fixtures/finland-k105-replay-edges-dos.json.gz', import.meta.url);
const replayEdges = JSON.parse(gunzipSync(readFileSync(replayEdgeFixture)));

for (const [name, edge] of Object.entries(replayEdges)) {
  test(`Chromium ${name} recording exports a native replay with no flight motion samples`, () => {
    const { browser, scenario, recording, plan, columns, playback, evidence } = edge;
    const bytes = encodeDosPracticeReplay(JSON.stringify(recording), scenario.initial);
    assert.equal(sha256(bytes), evidence.nativeReplaySha256);
    assert.equal(sha256(bytes), evidence.chromeReplaySha256);
    assert.equal(browser.live.trusted, true);
    const rows = playback.map(row => Object.fromEntries(columns.map((key, i) => [key, row[i]])));
    assert.equal(rows.length, browser.ticks);
    assert.equal(recording.frames.length, browser.ticks);
    assert.equal(evidence.liveTicks, browser.ticks);

    const replay = decodeReplay(bytes);
    assert.equal(replay.takeoffTick, 0);
    assert.equal(replay.motionStartTick, 0);
    assert.equal(replay.motionEndTick, browser.contact ?? 0);
    for (const [i, { tick, left, right }] of rows.entries()) {
      assert.equal(tick, i + 2);
      assert.deepEqual(replay.inputAt(tick), { left, right, motionY: 0 });
      assert.equal(recording.frames[i].dy, 0);
      assert.equal(recording.frames[i].buttons, left | (right << 1));
    }

    if (name === 'timeout') {
      assert.equal(replay.startTick, 0);
      assert.equal(browser.contact, null);
      assert.equal(browser.stop, 1085);
      assert.equal(browser.points, -129);
      assert.deepEqual(browser.marks, []);
      assert.equal(compareGateTiming(rows, { ...plan, endTick: browser.stop }), null);
      const result = rows.at(-1);
      for (let judge = 1; judge <= 5; judge++) assert.equal(result[`judge_counts_${judge}`], 0);
      const trajectory = rows.map(row => browser.fields.map(field => row[field]));
      assert.equal(sha256(JSON.stringify(trajectory)), browser.sha256);
    } else {
      assert.equal(replay.startTick, plan.transitions[0][0]);
      assert.equal(browser.fall, 5);
      assertBrowserRollout(name, rows, browser);
    }
  });
}

test('an empty DOS motion window can preserve a late contact tick and rejects motion samples', () => {
  const { browser, recording, scenario, evidence } = replayEdges['late-missed'];
  assert.equal(browser.contact, 1447);
  assert.ok(evidence.ignoredMotionReads.every(reads => reads.length > 0));
  const frames = recording.frames.map(frame => ({ ...frame, dy: frame.tick === 1 ? 1 : frame.dy }));
  assert.throws(() => encodeDosReplayFromFixedTicks(JSON.stringify({ ...recording, frames }), {
    ...scenario.initial, motionWindow: [0, browser.contact],
  }), /Vertical motion outside the DOS replay window at tick 2/);
});
