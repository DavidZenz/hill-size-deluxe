import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { compareScore, rolloutFields, rolloutStyleFields } from './finland-live-compare.mjs';
import { makeFinlandStressProbe, makeSingleButtonTakeoffProbe, makeTakeoffTimingProbe } from './replay.mjs';
import { rolloutDigest, simulateReplayRollout, simulateScoredContact } from './takeoff-sweep-rollout.mjs';

const original = readFileSync(new URL('../EXAMPLE.RPL', import.meta.url));

function assertRollout(name, replay, fields, expected, styleFields) {
  const frames = [];
  const styles = [];
  for (const state of simulateReplayRollout(replay)) {
    assert.equal(state.tick, expected.contact + frames.length, `${name}, tick`);
    assert.ok(state.tick <= expected.stop, `${name}, stop tick`);
    frames.push(rolloutFields(state));
    if (styleFields) styles.push(rolloutStyleFields(state));
  }
  assert.deepEqual(Object.keys(frames[0]), fields, `${name}, compared field schema`);
  assert.equal(frames.length, expected.ticks, `${name}, sample count`);
  assert.equal(frames.at(-1).tick, expected.stop, `${name}, stop tick`);
  assert.equal(frames.at(-1).stopped, 1, `${name}, stop flag`);
  if (styleFields) assert.equal(rolloutDigest(styleFields, styles), expected.styleSha256, `${name}, rollout style`);
  return frames;
}

function assertRolloutDigest(name, replay, fields, expected, styleFields) {
  const frames = assertRollout(name, replay, fields, expected, styleFields);
  assert.equal(rolloutDigest(fields, frames), expected.sha256, `${name}, rollout trajectory`);
}

const baseline = JSON.parse(readFileSync(new URL('./fixtures/finland-k105-baseline-rollout-dos.json', import.meta.url)));
for (const [name, replay] of [['clean', original], ['fall', makeSingleButtonTakeoffProbe(original)]]) {
  test(`the Finland ${name} baseline matches two complete DOS captures through stop`, () => {
    const expected = baseline.traces[name];
    assert.equal(expected.captures, 2);
    assertRolloutDigest(name, replay, baseline.fields, expected, baseline.styleFields);
  });
}

const stressFixture = new URL('./fixtures/finland-k105-stress-rollout-dos.json.gz', import.meta.url);
const stress = JSON.parse(gunzipSync(readFileSync(stressFixture)));
for (const name of ['missed-takeoff', 'strong-headwind', 'strong-tailwind', 'pitch-up', 'pitch-down']) {
  test(`the Finland ${name} stress replay matches DOS judging and rollout through stop`, () => {
    const expected = stress.traces[name];
    const replay = makeFinlandStressProbe(original, name);
    assert.ok(expected.captures >= 2);
    const frames = assertRollout(name, replay, stress.fields, expected, stress.styleFields);
    assert.equal(frames.length, expected.frames.length);
    for (const [index, frame] of frames.entries()) {
      for (const [column, field] of stress.fields.entries()) {
        assert.equal(frame[field], expected.frames[index][column], `${name}, tick ${frame.tick}, ${field}`);
      }
    }
    const { contact, score } = simulateScoredContact(replay);
    assert.deepEqual(compareScore(score, { ...expected.judges, tick: contact.tick }), []);
  });
}

test('all 96 Finland takeoff schedules match DOS from first contact through stop', () => {
  const fixture = process.env.FINLAND_TIMING_ROLLOUT_PATH
    ?? new URL('./fixtures/finland-k105-timing-rollout-dos.json.gz', import.meta.url);
  const { fields, traces, styleFields } = JSON.parse(gunzipSync(readFileSync(fixture)));
  assert.equal(Object.keys(traces).length, 96);
  for (let tick = 322; tick <= 353; tick++) {
    for (const delay of [0, 1, 3]) {
      const name = `${tick}-${delay}`;
      const expected = traces[name];
      assert.ok(expected.captures >= 1, `${name}, source captures`);
      assertRolloutDigest(name, makeTakeoffTimingProbe(original, tick, delay), fields, expected, styleFields);
    }
  }
});
