import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { comparePracticeRollout } from './finland-live-compare.mjs';
import { decodeReplay } from './replay.mjs';

const fixture = new URL('./fixtures/finland-k105-practice-dismissal-dos.json.gz', import.meta.url);
const { columns, cases, playback } = JSON.parse(gunzipSync(readFileSync(fixture)));
const toRows = (fields, frames) => frames.map(frame =>
  Object.fromEntries(fields.map((field, index) => [field, frame[index]])));

for (const [name, ticksAfterReveal] of [
  ['clean-cross-boundary', 61], ['clean-motion-only', null],
  ['fall-cross-boundary', 61], ['fall-left-after-draw', 61], ['fall-left-late', 81],
  ['fall-motion-only', null], ['fall-release-early', null],
]) {
  test(`Finland Practice ${name} matches DOS to its observed endpoint`, () => {
    const captures = cases.filter(item => item.name.startsWith(name + '-'));
    assert.deepEqual(captures.map(item => item.name), [name + '-a', name + '-b']);
    for (const item of captures) {
      const { dismissal, events, probe, verified } = item;
      const rows = toRows(columns, item.frames);
      const { last_judge: lastJudge } = probe.boundary;
      const cutoff = lastJudge + 60;
      const termination = probe.dismissed?.state;
      assert.equal(probe.requestedTick, lastJudge + dismissal.offset);
      assert.equal(probe.boundary.tick, probe.requestedTick - 1);
      assert.equal(rows[cutoff - 2].practice_ended, 0, item.name);
      assert.equal(rows[cutoff - 2].result_latch, 1, item.name);
      const bytes = Buffer.from(item.replay, 'base64');
      assert.equal(createHash('sha256').update(bytes).digest('hex'), item.replaySha256);

      if (ticksAfterReveal !== null) {
        assert.equal(termination.tick, lastJudge + ticksAfterReveal);
        assert.equal(termination.practice_ended, 1);
        assert.equal(termination.replay_mode, 0);
        assert.equal(termination.input_active, 1);
        assert.ok(termination.airborne || termination.p525c > 0.01);
        const [left, right] = dismissal.button === 0 ? [1, 0] : [0, 1];
        assert.equal(termination.left, left);
        assert.equal(termination.right, right);
        if (name.endsWith('cross-boundary')) assert.equal(rows[cutoff - 2].input_active, 1);
        else {
          assert.equal(probe.boundary.tick, termination.tick);
          assert.equal(probe.boundary.input_active, 0);
          assert.equal(probe.dismissed.lastDrawing.tick, termination.tick);
          assert.equal(probe.dismissed.lastDrawing.input_active, 0);
        }
        const terminalPoll = toRows(item.decisionFields, item.polls).find(row => row.practice_ended === 1);
        assert.equal(terminalPoll.tick, termination.tick);
        assert.equal(terminalPoll.input_active, termination.input_active);
      } else {
        assert.equal(termination, undefined);
        assert.equal(probe.stopped.tick, verified.stop);
        assert.equal(probe.stopped.practice_ended, 0);
        assert.equal(rows[cutoff - 2].input_active, 0);
        if (dismissal.motion) {
          const affected = rows.slice(probe.requestedTick - 3, probe.requestedTick + 1);
          assert.ok(affected.some(row => row.motion_y !== 0));
          assert.ok(affected.every(row => row.input_active === 0));
        } else {
          const release = events.at(-1);
          assert.equal(release.button, dismissal.button);
          assert.equal(release.down, false);
          assert.ok(release.afterObservedTick < cutoff);
        }
      }

      const compared = comparePracticeRollout(item.name, rows, { interruptedAt: termination?.tick });
      assert.equal(compared.status, 'match', JSON.stringify(compared.firstDifference));
      assert.equal(compared.dos.contact.tick, verified.contact);
      assert.equal(compared.stopTick, verified.stop);
      assert.equal(compared.rolloutTicks, verified.rolloutTicks);
      assert.deepEqual(compared.score.marks, verified.marks);
      assert.equal(compared.score.total, verified.points);
    }
  });
}

test('native replays saved at Practice dismissal continue through the DOS physical stop', () => {
  for (const trace of playback) {
    const source = cases.find(item => item.name === trace.source);
    const { inputAt } = decodeReplay(Buffer.from(source.replay, 'base64'));
    const rows = toRows(trace.fields, trace.frames).map(row => {
      const { left, right, motionY } = inputAt(row.tick);
      return { ...row, left, right, motion_y: motionY };
    });
    assert.equal(trace.gaps.length, 0, trace.source);
    assert.equal(trace.ticks, trace.endTick - 1, trace.source);
    const compared = comparePracticeRollout(trace.source, rows);
    assert.equal(compared.status, 'match', JSON.stringify(compared.firstDifference));
    assert.equal(compared.stopTick, trace.endTick);
    assert.ok(compared.stopTick > source.verified.interruptedAt);
    const truncated = toRows(columns, source.frames);
    assert.throws(() => comparePracticeRollout(trace.source, truncated), /rollout stop/);
    assert.throws(() => comparePracticeRollout(trace.source, truncated, {
      interruptedAt: source.verified.interruptedAt + 1,
    }), /observed Practice dismissal/);
  }
});
