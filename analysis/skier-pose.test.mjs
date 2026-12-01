import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { Group, Vector3 } from 'three';
import { createSkier, createSnowTrack } from '../web/slope-view.mjs';
import { playFinlandReplay } from './finland-jump.mjs';
import { finlandK105 } from './finland-k105.mjs';
import { advanceFinlandFlightStyle, evaluateFinlandJudging } from './finland-judging.mjs';
import { startFinlandRollout, stepFinlandRollout } from './finland-rollout.mjs';
import { makeSingleButtonTakeoffProbe } from './replay.mjs';

const archive = new URL('./fixtures/finland-k105-skier-pose-dos.json.gz', import.meta.url);
const { columns, cases, replaySha256 } = JSON.parse(gunzipSync(readFileSync(archive)));
const heightArchive = new URL('./fixtures/finland-k105-fall-screen-y-dos.json.gz', import.meta.url);
const replay = readFileSync(new URL('../EXAMPLE.RPL', import.meta.url));
assert.equal(createHash('sha256').update(replay).digest('hex'), replaySha256);

function* completeReplay(bytes) {
  let style = { cost: 0, airSeconds: 0, prepSeconds: 0 };
  let contact;
  for (const jump of playFinlandReplay(bytes)) {
    style = advanceFinlandFlightStyle(style, contact, jump.motion);
    contact = jump;
    if (!jump.motion.touchedGround) yield jump;
  }
  const { postResultSeed } = evaluateFinlandJudging(contact, style);
  let rollout = startFinlandRollout(contact, postResultSeed);
  yield rollout;
  while (rollout.status === 'rolling') {
    rollout = stepFinlandRollout(rollout);
    yield rollout;
  }
}

test('fall clearance brings the rendered body and skis closer to the native screen heights', () => {
  const { samples, points } = JSON.parse(gunzipSync(readFileSync(heightArchive)));
  const screen = new Map(samples.map(([tick, offset, ...pixels]) => [tick, { offset, pixels }]));
  const scale = 14 * 200 / 240;
  const anchor = 87;
  const track = createSnowTrack({ geometry: finlandK105, finishX: 280 });
  const scene = new Group();
  const place = createSkier(scene);
  const objectNames = ['upper-body', 'head', 'left-ski', 'right-ski', 'left-ski', 'right-ski'];
  const totals = points.map(() => ({ split: 0, uniform: 0, measured: 0 }));
  const withoutFall = frame => ({ ...frame, animation: { ...frame.animation, impact: null } });
  let previous;
  let checked = 0;
  for (const frame of completeReplay(makeSingleButtonTakeoffProbe(replay))) {
    const observed = screen.get(frame.tick);
    if (observed) {
      const row = cases.fall.rows[frame.tick - 2];
      const point = name => new Vector3(...['forward', 'height', 'lateral'].map(axis =>
        row[columns.indexOf(name + '_' + axis)]));
      const expected = observed.pixels.map((pixel, index) => {
        if (pixel === null) return null;
        const { x, y, z } = point(points[index]);
        // Reverse the native screen conversion at EXE 0x23523. Its rounded
        // Y is quantized to one pixel, and its camera and lateral shift are known.
        const localHeight = (anchor - pixel) / scale + observed.offset + 0.5 * z;
        assert.ok(Math.abs(localHeight - y) <= 0.5 / scale + 1e-8);
        return frame.motion.height + localHeight - finlandK105.landingHeight(frame.motion.x + x);
      });
      const rendered = () => objectNames.map((name, index) => {
        const reach = index >= 4 ? point(points[index]).distanceTo(point(points[index - 2])) : 0;
        const position = scene.getObjectByName(name).localToWorld(new Vector3(reach, 0, 0));
        return position.y - track.topAt(position.x);
      });
      place(withoutFall(frame), withoutFall(previous), 1, track);
      const uniform = rendered();
      place(frame, previous, 1, track);
      const split = rendered();
      for (const [index, target] of expected.entries()) {
        if (target === null) continue;
        assert.ok(split[index] <= uniform[index] + 1e-8, `tick ${frame.tick}, ${points[index]} rose`);
        totals[index].split += Math.abs(split[index] - target);
        totals[index].uniform += Math.abs(uniform[index] - target);
        totals[index].measured++;
      }
      if (frame.tick === 681) {
        assert.ok(Math.abs(split[0] - expected[0]) < 0.06);
        assert.ok(uniform[0] - split[0] > 0.9);
      }
      checked++;
    }
    previous = frame;
  }
  assert.equal(checked, samples.length);
  for (const [index, { split, uniform, measured }] of totals.entries()) {
    assert.ok(measured > 100 && split < uniform * 0.85, `${points[index]} error ${split / measured} vs ${uniform / measured}`);
  }
});

for (const [name, bytes] of [['clean', replay], ['fall', makeSingleButtonTakeoffProbe(replay)]]) {
  test(`Finland ${name} renders the DOS ski directions and body joints through full stop`, () => {
    const { rows, contactTick, stopTick } = cases[name];
    assert.equal(rows.length, stopTick - 1);
    const samples = new Map(rows.map((values, indexInReplay) => {
      const sample = Object.fromEntries(columns.map((key, index) => [key, values[index]]));
      assert.equal(sample.tick, indexInReplay + 2);
      return [sample.tick, sample];
    }));

    const scene = new Group();
    const place = createSkier(scene);
    const root = scene.children[0];
    // Compare the source pose before applying the rendered snow contact.
    const point = (object, x = 0, y = 0) =>
      scene.getObjectByName(object).localToWorld(new Vector3(x, y, 0)).sub(root.position);
    let previous;
    let checked = 0;
    for (const frame of completeReplay(bytes)) {
      const row = samples.get(frame.tick);
      if (row) {
        const nativePoint = name => new Vector3(row[name + '_forward'], row[name + '_height'], -row[name + '_lateral']);
        const check = (name, rendered, expected = nativePoint(name)) => {
          const error = rendered.distanceTo(expected);
          assert.ok(error < 1e-7, `tick ${frame.tick}, ${name}, error ${error}`);
        };
        const { animation, motion } = frame;
        if (previous?.phase < 11 && frame.phase === 11) assert.equal(frame.tick, contactTick);
        const activeAngles = {
          ...animation.bodyJoints,
          lean: animation.lean ?? { value: animation.posture.lean },
        };
        for (const [channel, { value }] of Object.entries(activeAngles)) {
          assert.equal(value + 0, row[channel], `tick ${frame.tick}, ${channel}`);
        }
        assert.deepEqual([motion.x, motion.height, Number(motion.airborne), frame.phase],
          [row.x, row.height, row.airborne, row.phase], `tick ${frame.tick}, motion`);
        place(frame, previous ?? frame, 1);
        check('hip', point('upper-body'));
        check('shoulder', point('upper-body', 0, 0.49));
        check('head', point('head'));
        for (const [index, side] of ['left', 'right'].entries()) {
          const limb = index + 1;
          check('knee' + limb, point(side + '-thigh', 0, 0.5));
          check('boot' + limb, point(side + '-shin', 0, 0.5));
          check('shoulder' + limb, point(side + '-upper-arm', 0, -0.5));
          check('elbow' + limb, point(side + '-forearm', 0, -0.5));
          check('hand' + limb, point(side + '-forearm', 0, 0.5));
          const ski = side + '-ski';
          const binding = point(ski);
          check('boot' + limb, binding);
          check(ski, point(ski, 1).sub(binding).normalize(),
            nativePoint('tip' + limb).sub(nativePoint('tail' + limb)).normalize());
        }
        checked++;
      }
      previous = frame;
    }
    assert.equal(checked, rows.length);
    assert.equal(previous.tick, stopTick);
  });
}
