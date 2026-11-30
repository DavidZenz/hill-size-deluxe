import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { playFinlandReplay } from './finland-jump.mjs';
import { advanceFinlandFlightStyle, evaluateFinlandJudging } from './finland-judging.mjs';
import {
  makeFinlandImpactProbe, makeFinlandJudgingProbe, makeFinlandStressProbe, makeSingleButtonTakeoffProbe, makeTakeoffTimingProbe,
} from './replay.mjs';

const original = readFileSync(new URL('../EXAMPLE.RPL', import.meta.url));
const fixture = JSON.parse(gunzipSync(readFileSync(new URL(
  './fixtures/finland-k105-judging-dos.json.gz', import.meta.url,
))));

function replayToContact(bytes, checkFlight) {
  let contact;
  let flight = { cost: 0, airSeconds: 0, prepSeconds: 0 };
  for (const frame of playFinlandReplay(bytes)) {
    flight = advanceFinlandFlightStyle(flight, contact, frame.motion);
    checkFlight?.(flight, frame);
    contact = frame;
  }
  return { contact, flight };
}

for (const [name, bytes] of [
  ['clean', original],
  ['parallel', makeFinlandJudgingProbe(original, 'parallel')],
  ['equal-marks', makeFinlandJudgingProbe(original, 'equal-marks')],
  ['one-button', makeSingleButtonTakeoffProbe(original)],
  ['impact-1', makeFinlandImpactProbe(original, 1)],
  ['impact-2', makeFinlandImpactProbe(original, 2)],
  ['impact-3', makeFinlandImpactProbe(original, 3)],
  ['missed-takeoff', makeFinlandStressProbe(original, 'missed-takeoff')],
  ['pitch-up', makeFinlandStressProbe(original, 'pitch-up')],
]) {
  test(`Finland ${name} reproduces flight deductions, judging and result RNG from replay input`, () => {
    const expected = fixture[name];
    const { contact, flight } = replayToContact(bytes, (style, frame) => {
      const [cost, airSeconds, prepSeconds] = expected.styles[frame.tick - 2];
      assert.equal(style.airSeconds, airSeconds, `tick ${frame.tick}, air time`);
      assert.equal(style.prepSeconds, prepSeconds, `tick ${frame.tick}, preparation time`);
      if (!frame.motion.touchedGround) assert.equal(style.cost, cost, `tick ${frame.tick}, style cost`);
    });
    assert.equal(contact.tick, expected.tick);
    assert.equal(contact.tick, expected.styles.length + 1);
    assert.equal(contact.animation.impact.fallType, expected.fallType);
    assert.equal(contact.landingOffset, expected.landingOffset);
    assert.equal(contact.takeoffTime, expected.takeoffTime);
    assert.equal(contact.result.scoringDistance, expected.scoringDistance);
    const score = evaluateFinlandJudging(contact, flight);
    assert.equal(score.capDraws, name === 'impact-2' ? 2 : 0);
    const { capDraws, ...result } = score;
    assert.deepEqual(result, expected.score);
  });
}

test('all 96 takeoff schedules match the five DOS judges, total score and post-result RNG', () => {
  const { fields, traces } = JSON.parse(gunzipSync(readFileSync(new URL(
    './fixtures/finland-k105-timing-scores-dos.json.gz', import.meta.url,
  ))));
  const judgingArchive = process.env.FINLAND_TIMING_JUDGES_PATH
    ?? new URL('./fixtures/finland-k105-timing-judges-dos.json.gz', import.meta.url);
  const judging = JSON.parse(gunzipSync(readFileSync(judgingArchive)));
  assert.equal(Object.keys(traces).length, 96);
  assert.equal(Object.keys(judging.traces).length, 96);
  assert.equal(judging.fields.length, 17);
  for (let tick = 322; tick <= 353; tick++) {
    for (const delay of [0, 1, 3]) {
      const name = `${tick}-${delay}`;
      const { sample, agreed } = traces[name];
      assert.ok(agreed >= 3, `${name}, independent DOS observations`);
      const bytes = makeTakeoffTimingProbe(original, tick, delay);
      const { contact, flight } = replayToContact(bytes);
      const score = evaluateFinlandJudging(contact, flight);
      const { fallType, penalty } = contact.animation.impact;
      const actual = {
        tick: contact.tick, p5236: score.total, p4c5a: score.flightDeduction,
        p4c5f: flight.airSeconds, p4c63: flight.prepSeconds, rng: score.postResultSeed,
        p4cb4: fallType, p4caa: penalty, p4c67: contact.takeoffTime, p4c8e: contact.landingOffset,
        scoring_distance: contact.result.scoringDistance,
      };
      for (const [index, field] of fields.entries()) {
        assert.equal(actual[field], sample[index], `${name}, contact tick ${contact.tick}, ${field}`);
      }
      const recorded = judging.traces[name];
      assert.ok(recorded.agreed >= 2, `${name}, independent DOS judging snapshots`);
      assert.equal(recorded.sample.length, judging.fields.length, `${name}, judging field count`);
      const observedJudges = Object.fromEntries(judging.fields.map((field, index) => [field, recorded.sample[index]]));
      const judges = { judge_low: score.lowJudge, judge_high: score.highJudge };
      for (const [index, mark] of score.marks.entries()) {
        judges[`judge_mark_${index + 1}`] = mark;
        judges[`judge_counts_${index + 1}`] = score.counted[index];
        judges[`judge_tick_${index + 1}`] = score.revealTicks[index];
      }
      for (const [field, computed] of Object.entries(judges)) {
        assert.equal(computed, observedJudges[field], `${name}, contact tick ${contact.tick}, ${field}`);
      }
    }
  }
});
