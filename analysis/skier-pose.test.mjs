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
    const track = createSnowTrack({ geometry: finlandK105, finishX: 280 });
    const root = scene.children[0];
    // Compare relative landmarks. The independent model has its own mesh
    // thickness and receives a whole-model correction for snow clearance.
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
        place(frame, previous ?? frame, 1, track);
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
