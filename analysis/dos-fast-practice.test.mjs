import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { summarizeDosTickTiming } from './dos-tick-timing.mjs';
import { comparePracticeRollout } from './finland-live-compare.mjs';
import { decodeFixedTickReplay } from './fixed-tick-input.mjs';
import { encodeDosPracticeReplay } from './practice-replay.mjs';
import { decodeReplay } from './replay.mjs';

const fixture = new URL('./fixtures/finland-k105-fast-practice-dos.json.gz', import.meta.url);
const { fields, cases } = JSON.parse(gunzipSync(readFileSync(fixture)));
const hash = value => createHash('sha256').update(value).digest('hex');
const rows = (columns, frames) => frames.map(frame => Object.fromEntries(columns.map((key, i) => [key, frame[i]])));

test('100,000-cycle Practice saves reproduce their recorded controls through full DOS replay playback', () => {
  for (const capture of cases) {
    const { name, replay, replaySha256, summary, clock, rate, liveFields, sharedFields, differences } = capture;
    const bytes = Buffer.from(replay, 'base64');
    assert.equal(hash(bytes), replaySha256, name);
    assert.equal(clock.emulator.cycles, 100000);
    assert.deepEqual(summarizeDosTickTiming(clock, rate.fromTick, rate.throughTick), rate, name);
    const { inputAt, startTick, takeoffTick, motionStartTick } = decodeReplay(bytes);
    assert.deepEqual([startTick, takeoffTick, motionStartTick], [summary.accepted, summary.takeoff, summary.motionStart]);
    const playback = rows(fields, capture.playback);
    for (const { tick, left, right, motion_y: motionY } of playback) {
      assert.deepEqual(inputAt(tick), { left, right, motionY }, `${name} at tick ${tick}`);
    }
    const modeled = comparePracticeRollout(name, playback);
    assert.equal(modeled.status, 'match', JSON.stringify(modeled.firstDifference));
    assert.equal(modeled.stopTick, summary.playback.stop);
    assert.deepEqual(modeled.score.marks, summary.playback.marks);
    assert.equal(modeled.score.total, summary.playback.points);
    const live = rows(liveFields, capture.live);
    const byTick = new Map(playback.map(row => [row.tick, row]));
    const common = live.filter(row => byTick.has(row.tick));
    const drawn = new Set(live.map(row => row.tick));
    assert.equal(common.length, summary.common);
    assert.deepEqual(common.flatMap(row => {
      const compared = byTick.get(row.tick);
      const changed = sharedFields.filter(field => row[field] !== compared[field]);
      return changed.length ? [[row.tick, changed]] : [];
    }), differences, name);
    const corroborated = rows(liveFields, capture.corroborated);
    assert.equal(corroborated.length, summary.corroborated);
    for (const row of corroborated) {
      assert.ok(!drawn.has(row.tick), `${name} at tick ${row.tick}`);
      assert.deepEqual(sharedFields.map(field => row[field]), sharedFields.map(field => byTick.get(row.tick)[field]));
    }
    if (capture.browser) {
      const { browser, recording } = capture.browser;
      const json = JSON.stringify(recording);
      assert.equal(browser.recordingSha256, hash(json));
      assert.equal(browser.byteIdentical, true);
      assert.equal(browser.ticks, playback.length);
      assert.equal(hash(encodeDosPracticeReplay(json, decodeReplay(bytes))), replaySha256);
      assert.equal(browser.sha256, hash(JSON.stringify(playback.map(row => browser.fields.map(field => row[field])))));
      assert.deepEqual(browser.marks, modeled.score.marks);
    }
  }
});

test('dispatching from draw observations avoids skipping the gate release and consumes the inrun mouse offset', () => {
  const polling = cases.find(entry => entry.name === 'polling-alias');
  const missedRelease = polling.events[1];
  assert.deepEqual([missedRelease.requestedTick, missedRelease.afterObservedTick], [75, 367]);
  assert.ok(polling.clock.observations.some(([time, tick, drawing]) =>
    time > polling.events[0].syncMicros && time < missedRelease.sentMicros && tick === 74 && drawing));

  const driven = cases.find(entry => entry.name === 'draw-driven');
  const { inputAt, landingLeftTick, landingRightTick } = decodeReplay(Buffer.from(driven.replay, 'base64'));
  assert.deepEqual(driven.events.slice(0, 4).map(event => event.afterObservedTick), [64, 75, 99, 335]);
  assert.deepEqual([driven.summary.accepted, driven.summary.takeoff, landingRightTick, landingLeftTick], [65, 336, 500, 522]);
  const live = rows(driven.liveFields, [...driven.live, ...driven.corroborated]);
  assert.equal(live.find(row => row.tick === 100).motion_y, 76);
  assert.deepEqual([100, 400, 430, 470].map(tick => inputAt(tick).motionY), [0, 3, -5, 8]);
  assert.deepEqual(driven.differences, [[349, ['phase']]]);
  assert.equal(driven.summary.common + driven.summary.corroborated, driven.playback.length);
  assert.ok(live.find(row => row.tick === 567).p5299 > 0);
});

test('a held takeoff release changes the live phase and the compact export rejects that change', () => {
  const capture = cases.find(entry => entry.name === 'held-through-release');
  assert.deepEqual(capture.differences, [343, 344, 345, 346, 348].map(tick => [tick, ['phase']]));
  const live = rows(capture.liveFields, capture.live);
  const atRelease = live.find(row => row.tick === 343);
  assert.deepEqual([atRelease.phase, atRelease.left, atRelease.right], [6, 1, 1]);
  const { inputAt, ...initial } = decodeReplay(Buffer.from(capture.replay, 'base64'));
  assert.deepEqual(inputAt(400), { left: 0, right: 0, motionY: 78 });
  assert.deepEqual(capture.motion[0], [400, [3]]);
  const raw = decodeFixedTickReplay(JSON.stringify(capture.browser.recording));
  const release = raw.frames[343 - 2].buttonChanges;
  for (let tick = 343; tick < 349; tick++) {
    Object.assign(raw.frames[tick - 2], { buttons: 3, buttonChanges: [] });
  }
  raw.frames[349 - 2].buttonChanges = release;
  assert.throws(() => encodeDosPracticeReplay(JSON.stringify(raw), initial), /DOS replay changes phase at tick 343/);
});
