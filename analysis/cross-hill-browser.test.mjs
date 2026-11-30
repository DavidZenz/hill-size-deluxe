import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { createLiveJumpInput } from '../web/live-jump-input.mjs';
import { startFinlandRollout } from './finland-rollout.mjs';
import { decodeFixedTickReplay, tickHz } from './fixed-tick-input.mjs';
import { encodeDosPracticeReplay } from './practice-replay.mjs';
import { compareRecordedJump } from './recorded-jump.mjs';
import { compareRecordedRollout } from './recorded-rollout.mjs';
import { recordedApproachCourse } from './recorded-terrain.mjs';
import { decodeReplay, encodeDosReplayFromFixedTicks } from './replay.mjs';
import { decodeMeasuredSlopes, prepareRecordedBrowserReplay, verifyRecordedCaptures, verifyRecordedJump } from './verify-recorded-jump.mjs';

const evidenceFile = new URL('./fixtures/cross-hill-browser-dos.json', import.meta.url);
const traceFile = new URL('./fixtures/cross-hill-jump-dos.json.gz', import.meta.url);
const { cases } = JSON.parse(readFileSync(evidenceFile));
const { traces } = JSON.parse(gunzipSync(readFileSync(traceFile)));
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

function recordControls(controls, stop) {
  const input = createLiveJumpInput();
  let held = 0, direction = 1;
  for (const { tick, buttons, verticalDeltas } of controls) {
    const time = (tick - 1.5) * 1000 / tickHz;
    for (const bit of [1, 2]) {
      if ((held ^ buttons) & bit) input.recordButton(time, bit, Boolean(buttons & bit));
    }
    for (const delta of verticalDeltas.filter(value => value !== 0)) {
      input.recordMove(time, direction, delta);
      direction = -direction;
    }
    held = buttons;
  }
  const frames = [];
  input.advanceTo((stop - 1) * 1000 / tickHz, frame => { frames.push(frame); });
  return JSON.stringify({ version: 1, tickHz, frames });
}

const registeredEvidence = new URL('./fixtures/registered-browser-dos.json.gz', import.meta.url);
const registeredCases = JSON.parse(gunzipSync(readFileSync(registeredEvidence))).cases;
test('Chromium verification covers a clean landing and a fall on every registered hill', () => {
  const expectedHills = Array.from({ length: 28 }, (_, index) => index + 5);
  assert.equal(registeredCases.length, 2 * expectedHills.length);
  for (const fall of [false, true]) {
    const hills = registeredCases.filter(({ browser }) => Boolean(browser.fall) === fall)
      .map(({ browser }) => decodeReplay(Buffer.from(browser.source, 'base64')).hillId);
    assert.deepEqual(hills.sort((a, b) => a - b), expectedHills);
  }
});

for (const { browser, dos, live } of registeredCases) {
  test(`registered K${browser.hill} ${browser.name} Chromium export matches fresh DOS through full stop`, () => {
    const source = Buffer.from(browser.source, 'base64');
    const { trace, scenario } = prepareRecordedBrowserReplay(source);
    const recording = recordControls(scenario.controls, trace.stop);
    assert.equal(trace.name, browser.name);
    assert.equal(sha256(recording), browser.recordingSha256);
    const exported = encodeDosReplayFromFixedTicks(recording, {
      ...scenario.initial, distanceText: browser.distance.toFixed(2), sampleLiveMouse: true,
    });
    assert.deepEqual(Buffer.from(exported), Buffer.from(browser.dosReplay, 'base64'));
    assert.equal(sha256(exported), browser.replaySha256);
    const contact = trace.approach.at(-1);
    const rows = [...trace.approach.slice(0, -1), ...trace.rollout];
    const verified = verifyRecordedJump(exported, scenario.recordedTerrain.distanceEvidence, contact, rows);
    assert.deepEqual([verified.hill, verified.contact, verified.stop, verified.totalPoints],
      [browser.hill, browser.contact, browser.stop, browser.points]);
    assert.deepEqual(verified.marks, browser.marks);
    assert.equal(contact.distance, browser.distance);
    assert.equal(contact.p4cb4, browser.fall);

    assert.equal(browser.ticks, rows.length);
    assert.equal(dos.fields.length, 126);
    assert.equal(dos.ticks, rows.length);
    assert.equal(sha256(JSON.stringify(rows.map(row => dos.fields.map(field => row[field])))), dos.valuesSha256);
    assert.equal(sha256(JSON.stringify(rows.map(row => browser.fields.map(field => row[field])))), browser.sha256);
    assert.equal(sha256(JSON.stringify(trace.rollout.map(row => [row.tick, row.p4c5a, row.p4c5f, row.p4c63]))),
      browser.rolloutStyleSha256);
    assert.equal(browser.live.trusted, true);

    const otherReplay = encodeDosReplayFromFixedTicks(recording, { ...scenario.initial, distanceText: 'AUDIT' });
    assert.throws(() => prepareRecordedBrowserReplay(otherReplay), /no archived cross-hill comparison/);
    if (live) {
      assert.equal(JSON.stringify(live.recording), recording);
      assert.equal(live.dosReplay, browser.dosReplay);
      assert.ok(live.clock.browserEvents.length > 0);
      assert.ok(live.clock.browserEvents.every(event => event.trusted));
    }
  });
}

for (const hill of [135, 170, 220]) {
  for (const name of ['clean', 'fall']) {
    test(`K${hill} ${name} Chromium input recording round-trips through DOS replay`, () => {
      const { browser, dos } = cases[`${name}-${hill}`];
      const source = traces.find(trace => trace.hill === hill && trace.name === name);
      const bytes = Buffer.from(source.replay, 'base64');
      assert.equal(sha256(bytes), browser.inputReplaySha256);
      const { trace, scenario } = prepareRecordedBrowserReplay(bytes);

      assert.ok(scenario.controls.every(control => control.verticalDeltas.length === 0));
      const recording = recordControls(scenario.controls, browser.stop);
      assert.equal(sha256(recording), browser.recordingSha256);
      const exported = encodeDosReplayFromFixedTicks(recording, {
        ...scenario.initial, distanceText: browser.distance.toFixed(2),
      });
      assert.equal(sha256(exported), browser.replaySha256);
      assert.equal(decodeReplay(exported).hillId, browser.hillId);

      const { jump, score, firstDifference } = compareRecordedJump(exported, trace.approach, scenario.recordedTerrain.distanceEvidence);
      assert.equal(firstDifference, null, JSON.stringify(firstDifference));
      assert.equal(jump.tick, browser.contact);
      assert.equal(jump.result.distance, browser.distance);
      assert.deepEqual(score.marks, browser.marks);
      assert.equal(score.total, browser.points);
      const rollout = compareRecordedRollout(trace.rollout, startFinlandRollout(jump, score.postResultSeed));
      assert.equal(rollout.firstDifference, null, JSON.stringify(rollout.firstDifference));

      const rows = [...trace.approach.slice(0, -1), ...trace.rollout];
      const trajectory = rows.map(row => browser.fields.map(field => row[field]));
      assert.equal(sha256(JSON.stringify(trajectory)), dos.trajectorySha256);
      assert.equal(browser.sha256, dos.trajectorySha256);
      assert.equal(rows.length, dos.ticks);
      assert.equal(dos.ticks, browser.stop - 1);
      assert.equal(browser.live.trusted, true);
    });
  }
}

const steeringInputs = [
  {
    hill: 135, id: 3, raw: [200, -250, 12, -9, 2], sampled: [127, -128, 12, -9, 2],
    outcome: { contact: 557, stop: 1454, distance: Math.fround(61.06), fall: 4 },
    checkpoints: [
      [336, { phase: 5, release_pending: 1, p4c67: 0.17453818023204803 }],
      [337, { phase: 7, airborne: 1 }],
    ],
  },
  {
    hill: 170, id: 2, raw: [200, -300, 10, -17, 8], sampled: [127, -128, 10, -17, 8],
    outcome: { contact: 637, stop: 1603, distance: 64.5, fall: 4 }, checkpoints: [],
  },
  {
    hill: 220, id: 4, raw: [2, -2, 1, -1], sampled: [2, -2, 1, -1],
    outcome: { contact: 732, stop: 1439, distance: Math.fround(101.12), fall: 0 },
    checkpoints: [
      [701, { phase: 8, right: 1 }],
      [722, { phase: 9, left: 1 }],
      [1225, { p52aa: 8 }],
    ],
  },
];

for (const { hill, id, raw, sampled, outcome, checkpoints } of steeringInputs) {
  test(`K${hill} steering preserves raw mouse counts and reproduces the DOS jump through stop`, () => {
    const path = new URL(`./fixtures/k${hill}-steering-browser-dos.json.gz`, import.meta.url);
    const fixture = JSON.parse(gunzipSync(readFileSync(path)));
    const { fields, samples, contact, stop, rawMotion, distanceEvidence, browser, dos } = fixture;
    const rows = samples.map(row => Object.fromEntries(fields.map((field, index) => [field, row[index]])));
    const trace = { approach: rows.slice(0, contact - 1), rollout: rows.slice(contact - 2), stop };
    const bytes = Buffer.from(fixture.sourceReplay, 'base64');
    assert.equal(sha256(bytes), fixture.sourceReplaySha256);
    const { scenario } = prepareRecordedBrowserReplay(bytes, { trace, distanceEvidence, rawMotion });
    const firstMotionTick = rawMotion[0][0];
    assert.throws(() => prepareRecordedBrowserReplay(bytes, { trace, distanceEvidence, rawMotion: [[firstMotionTick, [0]]] }),
      { message: `Raw mouse input differs from the DOS replay at tick ${firstMotionTick}` });
    const recording = recordControls(scenario.controls, stop);
    const { frames } = decodeFixedTickReplay(recording);
    const exported = encodeDosReplayFromFixedTicks(recording, {
      ...scenario.initial, distanceText: browser[0].distance.toFixed(2), sampleLiveMouse: true,
    });
    const decoded = decodeReplay(exported);
    assert.deepEqual(rawMotion.map(([tick]) => frames[tick - 2].dy), raw);
    assert.deepEqual(rawMotion.map(([tick]) => decoded.inputAt(tick).motionY), sampled);
    assert.equal(decoded.hillId, id);
    assert.equal(contact, outcome.contact);
    assert.equal(stop, outcome.stop);
    for (const [tick, expectedFields] of checkpoints) {
      assert.equal(rows[tick - 2].tick, tick);
      for (const [field, expected] of Object.entries(expectedFields)) assert.equal(rows[tick - 2][field], expected);
    }
    assert.equal(dos.ticks, stop - 1);
    assert.equal(dos.playbackCounts.length, 2);
    assert.ok(dos.playbackCounts.every(count => count > 0 && count <= dos.ticks));
    assert.equal(dos.fullReplay.replaySha256, sha256(exported));
    assert.equal(dos.fullReplay.midpointSamples, distanceEvidence.samples);

    const { jump, score, firstDifference, flight } = compareRecordedJump(exported, trace.approach, distanceEvidence);
    assert.equal(firstDifference, null, JSON.stringify(firstDifference));
    assert.equal(jump.animation.impact.fallType, outcome.fall);
    assert.equal(jump.result.distance, outcome.distance);
    assert.equal(jump.tick, contact);
    assert.deepEqual(score.marks, browser[0].marks);
    assert.deepEqual(dos.fullReplay.marks, score.marks);
    const rollout = compareRecordedRollout(trace.rollout,
      startFinlandRollout(jump, score.postResultSeed, { ...flight, cost: score.flightDeduction }));
    assert.equal(rollout.firstDifference, null, JSON.stringify(rollout.firstDifference));
    assert.equal(browser.length, 2);
    for (const run of browser) {
      for (const [field, expected] of Object.entries(outcome)) assert.equal(run[field], expected);
      assert.equal(run.live.trusted, true);
      assert.equal(run.recordingSha256, sha256(recording));
      assert.equal(run.replaySha256, sha256(exported));
      assert.equal(run.sha256, dos.trajectorySha256);
      assert.equal(run.sha256, sha256(JSON.stringify(rows.map(row => run.fields.map(field => row[field])))));
    }
  });
}

const missedTakeoffs = [
  { hill: 135, id: 3, gate: 65, contact: 425, stop: 1398, distance: 28.46,
    rebounds: { first: 446, immediate: [816], delayed: [590, 687, 770] } },
  { hill: 170, id: 2, gate: 65, contact: 502, stop: 1462, distance: 33.50,
    rebounds: { first: 520, immediate: [], delayed: [666, 748, 820] } },
  { hill: 220, id: 4, gate: 1084, contact: 1538, stop: 2613, distance: 39.23,
    rebounds: { first: 1551, immediate: [1650, 1710, 1760, 1827], delayed: [1930, 2014, 2083] } },
];

for (const { hill, id, gate, contact, stop, distance, rebounds } of missedTakeoffs) {
  test(`K${hill} missed takeoff at gate tick ${gate} round-trips through DOS replay`, () => {
    const path = new URL(`./fixtures/k${hill}-missed-browser-dos.json.gz`, import.meta.url);
    const fixture = JSON.parse(gunzipSync(readFileSync(path)));
    const { fields, samples, distanceEvidence, browser, dos } = fixture;
    assert.equal(fixture.contact, contact);
    assert.equal(fixture.stop, stop);
    const rows = samples.map(row => Object.fromEntries(fields.map((field, index) => [field, row[index]])));
    const trace = { approach: rows.slice(0, contact - 1), rollout: rows.slice(contact - 2), stop };
    const bytes = Buffer.from(fixture.sourceReplay, 'base64');
    assert.equal(sha256(bytes), fixture.sourceReplaySha256);
    const { scenario } = prepareRecordedBrowserReplay(bytes, { trace, distanceEvidence });
    assert.deepEqual(scenario.controls, [
      { tick: gate, buttons: 1, verticalDeltas: [], sampledY: 0 },
      { tick: gate + 1, buttons: 0, verticalDeltas: [], sampledY: 0 },
    ]);
    assert.deepEqual(rows.filter(row => row.left || row.right || row.motion_y).map(row => row.tick), [gate]);
    const airborne = trace.approach.filter(row => row.airborne);
    assert.ok(airborne.length > 0);
    assert.ok(airborne.every(row => row.phase === 3));

    const recording = recordControls(scenario.controls, stop);
    const exported = encodeDosReplayFromFixedTicks(recording, {
      ...scenario.initial, distanceText: distance.toFixed(2), sampleLiveMouse: true,
    });
    const replay = decodeReplay(exported);
    assert.equal(replay.hillId, id);
    assert.equal(replay.startTick, gate);
    assert.deepEqual([replay.takeoffTick, replay.motionStartTick, replay.motionEndTick], [0, 0, 0]);

    const slopes = decodeMeasuredSlopes(distanceEvidence);
    const { jump, score, firstDifference, flight } = compareRecordedJump(exported, trace.approach, { ...distanceEvidence, slopes });
    assert.equal(firstDifference, null, JSON.stringify(firstDifference));
    assert.equal(jump.tick, contact);
    assert.equal(jump.result.distance, Math.fround(distance));
    assert.equal(jump.animation.impact.fallType, 5);
    const rollout = compareRecordedRollout(trace.rollout,
      startFinlandRollout(jump, score.postResultSeed, { ...flight, cost: score.flightDeduction }));
    assert.equal(rollout.firstDifference, null, JSON.stringify(rollout.firstDifference));
    assert.deepEqual(rollout.rebounds, rebounds);

    assert.equal(dos.ticks, stop - 1);
    assert.equal(dos.checkedFields, 126);
    assert.equal(dos.playbackCounts.length, 2);
    assert.deepEqual(dos.fullReplay.marks, score.marks);
    assert.equal(dos.fullReplay.totalPoints, score.total);
    assert.equal(dos.fullReplay.midpointSamples, distanceEvidence.samples);
    assert.equal(dos.fullReplay.replaySha256, sha256(exported));
    assert.equal(browser.length, 3);
    assert.equal(browser[2].midpointSamples, slopes.length);
    for (const run of browser) {
      assert.equal(run.live.trusted, true);
      assert.equal(run.recordingSha256, sha256(recording));
      assert.equal(run.replaySha256, sha256(exported));
      assert.equal(run.sha256, dos.trajectorySha256);
      assert.equal(run.sha256, sha256(JSON.stringify(rows.map(row => run.fields.map(field => row[field])))));
    }
  });
}

test('offline rollout verification fills a polling gap and requires consistent evidence through full stop', t => {
  const fixturePath = new URL('./fixtures/k170-missed-browser-dos.json.gz', import.meta.url);
  const { fields, samples, distanceEvidence, sourceReplay, dos } = JSON.parse(gunzipSync(readFileSync(fixturePath)));
  const replay = Buffer.from(sourceReplay, 'base64');
  const directory = mkdtempSync(join(tmpdir(), 'dsj-rollout-verification-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const tickIndex = fields.indexOf('tick');
  const vxIndex = fields.indexOf('vx');
  const writeCapture = (name, omittedTick, changedTick) => {
    const path = join(directory, `${name}.csv`);
    const csv = ['cs,ip,' + fields.join(','), ...samples.flatMap(row => {
      if (row[tickIndex] === omittedTick) return [];
      const measured = row.slice();
      if (row[tickIndex] === changedTick) measured[vxIndex] += 1;
      return `3672,15000,${measured.join(',')}`;
    })].join('\n') + '\n';
    const evidence = { ...distanceEvidence, hill: 170, captureSha256: sha256(csv), replaySha256: sha256(replay) };
    writeFileSync(path, csv);
    writeFileSync(path + '.distance.json', JSON.stringify(evidence));
    return path;
  };

  const primary = writeCapture('primary', 400);
  const other = writeCapture('other', 401);
  assert.throws(() => verifyRecordedCaptures(replay, [primary]), /Missing completed DOS sample at tick 400/);
  const result = verifyRecordedCaptures(replay, [primary, other]);
  assert.deepEqual(result, { ...dos.fullReplay, replaySha256: sha256(replay),
    captureSamples: [dos.ticks - 1, dos.ticks - 1], recoveredTicks: 1 });

  const truncated = samples.slice(0, -1)
    .map(frame => Object.fromEntries(fields.map((field, index) => [field, frame[index]])));
  const touchdown = truncated.find(row => row.tick === dos.fullReplay.contact);
  const slopes = decodeMeasuredSlopes(distanceEvidence);
  assert.throws(() => verifyRecordedJump(replay, { ...distanceEvidence, slopes }, touchdown, truncated),
    { message: `Expected a verified full stop at the last DOS tick (${dos.fullReplay.stop - 1})` });

  const conflict = writeCapture('conflict', 401, 399);
  assert.throws(() => verifyRecordedCaptures(replay, [primary, conflict]), /DOS captures disagree at tick 399 on vx/);
  assert.throws(() => verifyRecordedCaptures(Buffer.from(replay).fill(0), [primary]), /capture, replay and distance evidence disagree/);
  const wrongSlopes = Buffer.from(distanceEvidence.midpointSlopes, 'base64');
  wrongSlopes.writeFloatLE(-wrongSlopes.readFloatLE(0), 0);
  assert.throws(() => decodeMeasuredSlopes({ ...distanceEvidence, midpointSlopes: wrongSlopes.toString('base64') }),
    /DOS slope samples differ from the saved query evidence/);
});

const nativePracticePath = new URL('./fixtures/cross-hill-practice-browser-dos.json.gz', import.meta.url);
const nativePractice = JSON.parse(gunzipSync(readFileSync(nativePracticePath)));
for (const { hill, id, motionTick, firstCount, distance, contact, stop } of [
  { hill: 135, id: 3, motionTick: 366, firstCount: 99, distance: 72, contact: 548, stop: 1306 },
  { hill: 170, id: 2, motionTick: 429, firstCount: 88, distance: 70.29, contact: 603, stop: 1387 },
  { hill: 220, id: 4, motionTick: 428, firstCount: 111, distance: 85.78, contact: 648, stop: 1480 },
]) {
  test(`K${hill} browser Practice export matches the native file and DOS rollout`, () => {
    const fixture = nativePractice.find(item => item.hill === hill);
    const { liveColumns, live, fields, replayStudio, scenario, compareFields, distanceEvidence, browser, offline } = fixture;
    const rows = replayStudio.map(row => Object.fromEntries(fields.map((field, index) => [field, row[index]])));
    const controls = recordControls(scenario.controls, stop);
    const { frames } = decodeFixedTickReplay(controls);
    const measurement = { ...distanceEvidence, slopes: decodeMeasuredSlopes(distanceEvidence) };
    const courseAt = tick => recordedApproachCourse(rows[tick - 2], rows[0].x, measurement);
    const bytes = Buffer.from(fixture.nativeReplay, 'base64');
    assert.equal(sha256(bytes), fixture.nativeReplaySha256);
    assert.deepEqual(Buffer.from(encodeDosPracticeReplay(controls, scenario.initial, courseAt)), bytes);
    assert.throws(() => encodeDosPracticeReplay(controls, scenario.initial, tick => tick < 5 ? courseAt(tick) : undefined),
      /Missing course at DOS tick 5/);
    const replay = decodeReplay(bytes);
    assert.equal(replay.hillId, id);
    assert.equal(replay.startTick, 65);
    assert.equal(replay.motionEndTick, contact);
    assert.deepEqual(frames.slice(65 - 2, 75 - 2).map(frame => frame.buttons), Array(10).fill(1));
    assert.deepEqual([65, 66, 74, 75].map(tick => replay.inputAt(tick).left), [1, 0, 0, 0]);
    assert.deepEqual([motionTick, motionTick + 23, 950].map(tick => frames[tick - 2].dy), [firstCount, 10, 12]);
    assert.deepEqual([motionTick, motionTick + 23, 950].map(tick => replay.inputAt(tick).motionY), [firstCount, 10, 0]);
    assert.equal(rows[950 - 2].airborne, Number(hill === 220));

    assert.equal(rows.length, stop - 1);
    assert.equal(live.length, rows.length);
    assert.equal(fixture.untouchedCounts.length, 2);
    assert.equal(fixture.untouchedCounts[0], rows.length);
    assert.equal(compareFields.length, 123);
    const columns = Object.fromEntries(liveColumns.map((field, index) => [field, index]));
    for (const [index, row] of rows.entries()) {
      assert.equal(row.tick, index + 2);
      assert.deepEqual(replay.inputAt(row.tick), { left: row.left, right: row.right, motionY: row.motion_y });
      const liveRow = live[index];
      assert.equal(frames[index].dy, liveRow[columns.motion_y]);
      assert.equal(frames[index].buttons, liveRow[columns.left] | (liveRow[columns.right] << 1));
      for (const field of compareFields) assert.equal(row[field], liveRow[columns[field]], `${field} at tick ${row.tick}`);
    }
    const { firstDifference, jump, score, flight } = compareRecordedJump(bytes, rows.slice(0, contact - 1), measurement);
    assert.equal(firstDifference, null, JSON.stringify(firstDifference));
    assert.equal(jump.tick, contact);
    assert.equal(jump.result.distance, Math.fround(distance));
    assert.deepEqual(score.marks, offline.marks);
    const rollout = compareRecordedRollout(rows.slice(contact - 2),
      startFinlandRollout(jump, score.postResultSeed, { ...flight, cost: score.flightDeduction }));
    assert.equal(rollout.firstDifference, null, JSON.stringify(rollout.firstDifference));

    assert.equal(browser.length, 2);
    for (const run of browser) {
      assert.equal(run.live.trusted, true);
      assert.equal(run.replaySha256, sha256(bytes));
      assert.equal(run.recordingSha256, sha256(controls));
      assert.equal(run.stop, stop);
      assert.equal(run.sha256, sha256(JSON.stringify(rows.map(row => run.fields.map(field => row[field])))));
    }
  });
}

const inrunContactPath = new URL('./fixtures/cross-hill-inrun-contact-dos.json.gz', import.meta.url);
const inrunContacts = JSON.parse(gunzipSync(readFileSync(inrunContactPath)));
for (const [hill, contact, stop, penalty, points] of [
  [135, 333, 1467, 25, -183],
  [170, 399, 1549, 16, -84],
  [220, 398, 1583, 0, -144],
]) {
  test(`K${hill} inrun contact bypasses distance integration and matches DOS through stop`, () => {
    const fixture = inrunContacts.find(item => item.hill === hill);
    const { fields, rows: samples, distanceEvidence, scenario, browser, slideOffTick } = fixture;
    const rows = samples.map(row => Object.fromEntries(fields.map((field, index) => [field, row[index]])));
    const touchdown = rows[contact - 2];
    assert.equal(touchdown.tick, contact);
    assert.ok(touchdown.x < touchdown.p457e);
    assert.equal(touchdown.p4cb4, 2);
    assert.equal(touchdown.p4caa, penalty);
    assert.equal(touchdown.p4c55, -1);
    assert.ok(touchdown.p4c67 < 0);
    assert.deepEqual([touchdown.distance, touchdown.scoring_distance], [0, 0]);
    assert.equal(rows[slideOffTick - 2].phase, 11);
    assert.equal(rows[slideOffTick - 2].airborne, 1);
    assert.equal(rows[slideOffTick - 3].airborne, 0);
    assert.equal(rows[slideOffTick - 2].p4c88, 0);

    const slopes = decodeMeasuredSlopes(distanceEvidence);
    assert.deepEqual(slopes, []);
    assert.equal(distanceEvidence.start, distanceEvidence.end);
    const bytes = Buffer.from(fixture.sourceReplay, 'base64');
    assert.equal(sha256(bytes), fixture.replaySha256);
    const evidence = { ...distanceEvidence, slopes };
    const report = verifyRecordedJump(bytes, evidence, touchdown, rows);
    assert.equal(report.midpointSamples, 0);
    assert.equal(report.totalPoints, points);
    assert.equal(report.stop, stop);
    assert.equal(report.ticks, stop - 1);
    assert.deepEqual(report.marks, Array(5).fill(20));
    assert.throws(() => verifyRecordedJump(bytes, { ...evidence, nativeTotal: 1 }, touchdown, rows),
      /Unexpected distance evidence for inrun contact/);

    const recording = recordControls(scenario.controls, stop);
    const courseAt = tick => recordedApproachCourse(rows[tick - 2], rows[0].x, evidence);
    const exported = encodeDosPracticeReplay(recording, scenario.initial, courseAt);
    const replay = decodeReplay(exported);
    assert.equal(replay.motionEndTick, contact);
    assert.equal(replay.distanceText, '0.00');
    assert.equal(fixture.playbackTicks, rows.length);
    assert.equal(browser.length, 2);
    for (const run of browser) {
      assert.equal(run.live.trusted, true);
      assert.equal(run.replaySha256, sha256(exported));
      assert.equal(run.recordingSha256, sha256(recording));
      assert.equal(run.sha256, sha256(JSON.stringify(rows.map(row => run.fields.map(field => row[field])))));
    }
  });
}

test('a scored contact still requires measured slopes', () => {
  const source = traces.find(trace => trace.hill === 135 && trace.name === 'clean');
  const bytes = Buffer.from(source.replay, 'base64');
  assert.throws(() => verifyRecordedJump(bytes, { slopes: [] }), /Missing DOS slope samples for touchdown/);
});
