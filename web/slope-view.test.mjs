import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Group, MathUtils, Vector3 } from 'three';
import { defaultHill, hills } from './hills.mjs';
import { createRun, demoInput } from './simulation.mjs';
import { createSkier, createSnowTrack } from './slope-view.mjs';

function simulateFall(hill, missedTakeoff, check) {
  const run = createRun(hill, 502);
  let held = 0;
  while (run.phase !== 'finished') {
    const demo = demoInput(run, hill, held);
    const buttons = missedTakeoff || run.phase === 'flight' ? 0 : demo.buttons;
    run.step({ buttons, dx: 0, dy: 0, buttonChanges: held === buttons ? [] : [buttons] });
    held = buttons;
    if (run.result?.fell) check(run);
  }
  assert.equal(run.result.fell, true);
  assert.equal(run.state.status, 'stopped');
  return run;
}

for (const [hill, missedTakeoff] of [[hills[0], true], [defaultHill, false], [hills.at(-1), false]]) {
  test(`K${hill.kPoint} keeps the body and skis above the rendered slope throughout a fall`, () => {
    const scene = new Group();
    const place = createSkier(scene);
    const track = createSnowTrack(hill);
    const vertex = new Vector3();
    let sawRebound = false;
    simulateFall(hill, missedTakeoff, run => {
      sawRebound ||= run.state.motion.airborne;
      for (const alpha of [0, 0.5, 1]) {
        place(run.state, run.previous, alpha, track);
        scene.updateMatrixWorld(true);
        scene.traverse(part => {
          if (!part.isMesh) return;
          const vertices = part.geometry.getAttribute('position');
          for (let index = 0; index < vertices.count; index++) {
            vertex.fromBufferAttribute(vertices, index).applyMatrix4(part.matrixWorld);
            assert.ok(vertex.y >= track.topAt(vertex.x), `tick ${run.state.tick}, interpolation ${alpha}`);
          }
        });
      }
    });
    assert.ok(sawRebound);
  });
}

test('a tumble drives the torso and both skis from independent interpolated joint values', () => {
  const scene = new Group();
  const place = createSkier(scene);
  const track = createSnowTrack(defaultHill);
  const torso = scene.getObjectByName('upper-body');
  const left = scene.getObjectByName('left-ski');
  const right = scene.getObjectByName('right-ski');
  let checked = 0;
  const run = simulateFall(defaultHill, false, ({ state, previous }) => {
    if (state.phase !== 12 || previous.phase !== 12) return;
    const { animation } = state;
    const before = previous.animation;
    if (Math.abs(animation.yaw - animation.secondYaw) < 0.05) return;
    place(state, previous, 0.5, track);
    assert.equal(torso.rotation.z, MathUtils.lerp(before.torso.pitch, animation.torso.pitch, 0.5) - Math.PI / 2);
    assert.equal(left.rotation.z, MathUtils.lerp(before.firstSurfaceAngle, animation.firstSurfaceAngle, 0.5));
    assert.equal(right.rotation.z, MathUtils.lerp(before.secondSurfaceAngle, animation.secondSurfaceAngle, 0.5));
    assert.equal(left.rotation.y, -MathUtils.lerp(before.yaw, animation.yaw, 0.5));
    assert.equal(right.rotation.y, MathUtils.lerp(before.secondYaw, animation.secondYaw, 0.5));
    assert.equal(scene.children[0].rotation.z, 0);
    checked++;
  });
  assert.ok(checked > 0);
  assert.deepEqual([run.result.distance, run.result.contactTick, run.state.tick], [Math.fround(80.69), 761, 1202]);
});

test('mesh edges clear the takeoff lip after an early takeoff falls back onto the inrun', () => {
  const hill = hills.find(hill => hill.kPoint === 200);
  const lip = hill.geometry.takeoffX;
  const run = createRun(hill, 502);
  let held = 0;
  let jumped = false;
  while (run.state.tick < 617 && run.phase !== 'finished') {
    const buttons = Number(!jumped && run.state.phase === 3 && run.state.motion.x >= lip - 40);
    jumped ||= buttons === 1;
    run.step({ buttons, dx: 0, dy: 0, buttonChanges: held === buttons ? [] : [buttons] });
    held = buttons;
  }
  assert.equal(run.result.fell, true);
  assert.equal(run.result.distance, 0);
  assert.equal(run.state.tick, 617);

  const scene = new Group();
  const track = createSnowTrack(hill);
  createSkier(scene)(run.state, run.previous, 0.75, track);
  scene.updateMatrixWorld(true);
  const from = new Vector3();
  const to = new Vector3();
  let crossings = 0;
  scene.traverse(part => {
    if (!part.isMesh) return;
    const vertices = part.geometry.getAttribute('position');
    const indices = part.geometry.index;
    for (let start = 0; start < indices.count; start += 3) {
      for (let edge = 0; edge < 3; edge++) {
        from.fromBufferAttribute(vertices, indices.getX(start + edge)).applyMatrix4(part.matrixWorld);
        to.fromBufferAttribute(vertices, indices.getX(start + (edge + 1) % 3)).applyMatrix4(part.matrixWorld);
        if ((from.x <= lip) === (to.x <= lip)) continue;
        from.lerp(to, (lip - from.x) / (to.x - from.x));
        assert.ok(from.y >= track.topAt(lip), `mesh edge at x=${from.x}, y=${from.y}`);
        crossings++;
      }
    }
  });
  assert.ok(crossings > 0);
});
