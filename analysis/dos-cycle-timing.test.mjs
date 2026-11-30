import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { summarizeDosTickTiming } from './dos-tick-timing.mjs';
import { makeSingleButtonTakeoffProbe } from './replay.mjs';
import { simulateScoredContact, simulateReplayRollout } from './takeoff-sweep-rollout.mjs';

const fixture = new URL('./fixtures/finland-k105-dos-cycle-timing.json.gz', import.meta.url);

test('CPU cycle settings change the host pace while the observed DOS jump stays tick-exact', () => {
  const { metadata, profiles, coverage, gateProbes } = JSON.parse(gunzipSync(readFileSync(fixture)));
  assert.equal(metadata.stepSeconds, Math.fround(1 / 70));
  const comparable = [8000, 16000, 40000, 64000, 100000].map(cycles => {
    const profile = profiles.find(entry => entry.mode === 'clean' && entry.cycles === cycles
      && !entry.frameSamples);
    assert.ok(profile, `missing ${cycles}-cycle observation`);
    return profile.sharedWindow.hertz;
  });
  for (const [index, interval] of comparable.slice(1).entries()) {
    assert.ok(comparable[index][1] < interval[0]);
  }
  assert.ok(comparable.at(-1)[0] <= 70 && comparable.at(-1)[1] >= 70);
  const alternate = profiles.find(entry => entry.mode === 'fall' && entry.cycles === 100000 && entry.pollMs === 2);
  assert.ok(alternate?.matchedTicks.includes(337));

  const groups = new Map();
  for (const profile of profiles) {
    assert.deepEqual(summarizeDosTickTiming(profile.clock, 100, profile.report.throughTick), profile.report);
    assert.deepEqual(summarizeDosTickTiming(profile.clock, 100, 450), profile.sharedWindow);
    assert.equal(profile.clock.observations.at(-1)[1] >= profile.endTick, true);
    const name = `${profile.mode}-${profile.cycles}`;
    const group = groups.get(name) ?? { ticks: new Set(), endTick: 0 };
    for (const tick of profile.matchedTicks) group.ticks.add(tick);
    group.endTick = Math.max(group.endTick, profile.endTick);
    groups.set(name, group);
  }
  for (const [name, { ticks, endTick }] of groups) {
    const missing = Array.from({ length: endTick - 1 }, (_, index) => index + 2).filter(tick => !ticks.has(tick));
    assert.deepEqual(coverage[name], { samples: ticks.size, missing }, name);
  }

  assert.equal(gateProbes.length, 2);
  for (const probe of gateProbes) {
    assert.equal(probe.cycles, 100000);
    assert.deepEqual(summarizeDosTickTiming(probe.clock, 10, 60), probe.report);
    const press = probe.events[0];
    const [time, tick, drawing, left] = probe.observation;
    assert.ok(time >= press.syncMicros);
    assert.equal(tick, probe.gateTick);
    assert.equal(drawing, 1);
    assert.equal(left, 1);
    assert.equal(probe.sample.phase, 2);
    assert.equal(probe.tickDelta, tick - press.afterObservedTick);
    assert.equal(probe.hostToDrawMicros, time - press.sentMicros);
  }

  const reference = readFileSync(new URL('../EXAMPLE.RPL', import.meta.url));
  for (const [mode, bytes, expectedContact, expectedStop] of [
    ['clean', reference, 693, 1131],
    ['fall', Buffer.from(makeSingleButtonTakeoffProbe(reference)), 529, 1205],
  ]) {
    const repeats = profiles.filter(entry => entry.mode === mode && entry.cycles === 100000 && !entry.prefix);
    assert.ok(repeats.length >= 2);
    assert.ok(repeats.every(entry => entry.frameSamples));
    assert.deepEqual(coverage[`${mode}-100000`], { samples: expectedStop - 1, missing: [] });
    const { contact } = simulateScoredContact(bytes);
    const stop = [...simulateReplayRollout(bytes)].at(-1);
    assert.equal(contact.tick, expectedContact);
    assert.equal(stop.tick, expectedStop);
    for (const profile of repeats) {
      assert.equal(profile.contact, contact.tick);
      assert.equal(profile.distance, contact.result.distance);
      assert.equal(profile.stop, stop.tick);
    }
  }
});
