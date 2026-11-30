import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import clock from './dos-host-clock.cjs';
import { summarizeDosTickTiming } from './dos-tick-timing.mjs';
import { rolloutFields, rolloutStyleFields } from './finland-live-compare.mjs';
import { rolloutDigest, simulateReplayRollout, simulateScoredContact } from './takeoff-sweep-rollout.mjs';

test('clock bounds allow the guest to skip an unobserved tick between host polls', () => {
  const observations = [
    [1000, 10, 1], [1005, 10, 0], [1015, 11, 1], [1030, 13, 1],
    [1045, 14, 0], [1050, 14, 1], [1060, 15, 1],
  ].map(sample => [...sample, 0, 0, 0]);
  const trace = { fields: clock.fields, observations };
  const result = summarizeDosTickTiming(trace, 11, 14);
  assert.deepEqual(result.start, [1005, 1015]);
  assert.deepEqual(result.end, [1030, 1045]);
  assert.deepEqual(result.durationMicros, [15, 40]);
  assert.deepEqual(result.hertz, [75000, 200000]);
  assert.equal(result.drawnTicks, 3);
  assert.equal(result.rawTicks, 3);
  assert.equal(result.longestPollGapMicros, 15);
  assert.throws(() => summarizeDosTickTiming(trace, 10, 14), /does not bracket/);
  assert.throws(() => summarizeDosTickTiming({ ...trace, observations: observations.toReversed() }, 11, 14), /monotonic/);
});

const fixture = new URL('./fixtures/finland-k105-dos-host-clock.json.gz', import.meta.url);

test('measured DOS host clocks preserve tick-exact trajectories under both capture wrappers', () => {
  const { metadata, profiles, trajectories, sparse } = JSON.parse(gunzipSync(readFileSync(fixture)));
  const { stock, adjusted } = metadata.wrappers;
  assert.equal(stock.wasmSha256, adjusted.wasmSha256);
  assert.notEqual(stock.glueSha256, adjusted.glueSha256);
  assert.deepEqual([stock.hostYieldMs, adjusted.hostYieldMs], [24, 2]);
  assert.equal(metadata.cycles, 40000);
  assert.equal(metadata.simulationStepSeconds, Math.fround(1 / 70));
  assert.equal(profiles.length, 8);

  const byName = new Map(profiles.map(profile => [profile.name, profile]));
  assert.equal(sparse.pollMs, 8);
  assert.equal(sparse.emulator.wrapperSha256, stock.glueSha256);
  assert.equal(sparse.emulator.wasmSha256, stock.wasmSha256);
  assert.deepEqual(summarizeDosTickTiming(sparse.clock, 100, 700), sparse.report);
  assert.deepEqual(summarizeDosTickTiming(byName.get('stock-clean-a').clock, 100, 700), sparse.baselineReport);
  assert.equal(sparse.matchedThroughContact, 612);
  const [sparseLow, sparseHigh] = sparse.report.hertz;
  const [denseLow, denseHigh] = sparse.baselineReport.hertz;
  assert.ok(Math.max(sparseLow, denseLow) <= Math.min(sparseHigh, denseHigh));
  assert.ok(profiles.some(profile => profile.emulator?.wrapperSha256 === stock.glueSha256));
  for (const profile of profiles) {
    const { report, clock: timing, stop } = profile;
    if (profile.emulator) {
      assert.equal(profile.emulator.wrapperSha256, metadata.wrappers[profile.wrapper].glueSha256);
      assert.equal(profile.emulator.wasmSha256, metadata.wrappers[profile.wrapper].wasmSha256);
    }
    assert.deepEqual(summarizeDosTickTiming(timing, report.fromTick, report.throughTick), report);
    assert.equal(timing.observations.at(-1)[1], stop);
    for (const event of profile.events ?? []) {
      const { sentMicros, syncMicros, firstDraw, afterObservedTick } = event;
      assert.equal(firstDraw.tick, afterObservedTick + 1);
      assert.ok(firstDraw.time >= syncMicros && syncMicros >= sentMicros);
      assert.equal(firstDraw.time - sentMicros, event.untilDrawMicros);
      assert.ok(timing.observations.some(sample => sample[0] === firstDraw.time && sample[1] === firstDraw.tick
        && sample[2] === 1 && sample[3] === firstDraw.left && sample[4] === firstDraw.right && sample[5] === firstDraw.dy));
    }
  }
  for (const expected of trajectories) {
    for (const name of expected.names) {
      const profile = byName.get(name);
      const bytes = profile.replaySource === 'local-bundled'
        ? readFileSync(new URL('../EXAMPLE.RPL', import.meta.url))
        : Buffer.from(profile.replay, 'base64');
      assert.equal(createHash('sha256').update(bytes).digest('hex'), profile.replaySha256);
      const { contact, score } = simulateScoredContact(bytes);
      assert.equal(contact.tick, expected.contact);
      assert.equal(contact.result.distance, expected.distance);
      assert.deepEqual(score.marks, expected.marks);
      assert.equal(score.total, expected.points);
      const states = [...simulateReplayRollout(bytes)];
      assert.equal(states.at(-1).tick, expected.stop);
      const rows = states.map(state => ({ ...rolloutFields(state), ...rolloutStyleFields(state) }));
      assert.equal(rolloutDigest(expected.rolloutFields, rows), expected.rolloutSha256, name);
    }
  }
  assert.deepEqual(['stock-clean-a', 'stock-fall'].map(name => {
    const result = trajectories.find(trace => trace.names.includes(name));
    return [result.contact, result.distance, result.stop];
  }), [[693, Math.fround(109.25), 1131], [529, Math.fround(54.59), 1205]]);
});
