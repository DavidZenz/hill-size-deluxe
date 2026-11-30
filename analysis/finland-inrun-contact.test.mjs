import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { comparePracticeRollout } from './finland-live-compare.mjs';
import { playFinlandReplay } from './finland-jump.mjs';
import { createFixedTickInput, tickHz } from './fixed-tick-input.mjs';
import { GameRandom } from './game-random.mjs';
import { encodeDosPracticeReplay } from './practice-replay.mjs';
import { recordedJumpFields } from './recorded-jump.mjs';
import { decodeReplay } from './replay.mjs';
import { differingFields } from './takeoff-sweep-compare.mjs';
import { simulateReplayRollout, simulateScoredContact } from './takeoff-sweep-rollout.mjs';
import { stepWind } from './wind.mjs';

const path = new URL('./fixtures/finland-k105-inrun-contact-dos.json.gz', import.meta.url);
const { cases } = JSON.parse(gunzipSync(readFileSync(path)));
const sha256 = input => createHash('sha256').update(input).digest('hex');

for (const { name, sourceReplay, sourceReplaySha256, counts, fields, samples, contact, stop, departure, browser } of cases) {
  test(`Finland early takeoff ${name} matches the inrun contact and disqualified rollout`, () => {
    const bytes = Buffer.from(sourceReplay, 'base64');
    assert.equal(sha256(bytes), sourceReplaySha256);
    const rows = samples.map(row => Object.fromEntries(fields.map((field, index) => [field, row[index]])));
    assert.equal(rows.length, stop - 1);
    assert.equal(counts.length, 2);
    assert.ok(counts.every(count => count > 0 && count <= rows.length));
    const replay = decodeReplay(bytes);
    for (const row of rows) {
      assert.deepEqual(replay.inputAt(row.tick), { left: row.left, right: row.right, motionY: row.motion_y });
    }

    for (const jump of playFinlandReplay(bytes)) {
      const expected = recordedJumpFields(jump);
      if (jump.finished) delete expected.rng;
      assert.deepEqual(differingFields(expected, rows[jump.tick - 2]), [], `tick ${jump.tick}`);
    }
    const result = comparePracticeRollout(name, rows);
    assert.equal(result.status, 'match', JSON.stringify(result.firstDifference));
    assert.equal(result.stopTick, stop);
    const { contact: jumper, score } = simulateScoredContact(bytes);
    assert.equal(jumper.tick, contact);
    assert.ok(jumper.motion.x < jumper.course.takeoffX);
    assert.equal(jumper.gateSeconds, -1);
    assert.ok(jumper.takeoffTime < 0);
    assert.deepEqual(jumper.result, { disqualified: true, distance: 0, scoringDistance: 0, total: -129 });
    assert.deepEqual(score.counted, [0, 0, 0, 0, 0]);
    assert.deepEqual(score.revealTicks, [0, 0, 0, 0, 0]);
    assert.equal(score.postResultSeed, rows[contact - 2].rng);
    assert.equal(jumper.animation.impact.fallType, name === '330-1' ? 2 : 4);

    const rollout = [...simulateReplayRollout(bytes)];
    const previous = rollout[departure - contact - 1];
    const released = rollout[departure - contact];
    assert.equal(released.motion.leftGround, true);
    assert.equal(released.motion.airborne, true);
    assert.equal(released.motion.impulseUp, 0);
    assert.equal(released.motion.impulseX, 0);
    assert.equal(previous.phase, released.phase);
    const random = new GameRandom(stepWind(previous.wind, departure).seed);
    for (let index = 0; index < 38; index++) random.below(1);
    assert.equal(released.wind.seed, random.seed);
    if (name === '95-1') assert.equal(departure, 440);

    if (browser) {
      const { scenario, evidence, trials, nativePlaybackSamples } = browser;
      const input = createFixedTickInput(0);
      for (const { tick, buttons } of scenario.controls) {
        input.recordButton((tick - 1.5) * 1000 / tickHz, 1, Boolean(buttons & 1));
      }
      input.advanceTo((stop - 1) * 1000 / tickHz);
      const recording = input.exportReplay();
      const replayBytes = encodeDosPracticeReplay(recording, scenario.initial);
      assert.equal(decodeReplay(replayBytes).motionEndTick, contact);
      assert.equal(trials, 2);
      assert.equal(nativePlaybackSamples, rows.length);
      assert.equal(evidence.live.trusted, true);
      assert.equal(evidence.recordingSha256, sha256(recording));
      assert.equal(evidence.replaySha256, sha256(replayBytes));
      assert.equal(evidence.sha256, sha256(JSON.stringify(rows.map(row => evidence.fields.map(field => row[field])))));
    }
  });
}
