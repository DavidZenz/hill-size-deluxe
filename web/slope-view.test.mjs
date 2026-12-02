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
    const point = (name, y = 0) => scene.getObjectByName(name).localToWorld(new Vector3(0, y, 0));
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
        for (const [side, width] of [['left', -0.22], ['right', 0.22]]) {
          const shoulder = scene.getObjectByName('upper-body').localToWorld(new Vector3(0, 0.49, width));
          assert.ok(point(side + '-upper-arm', -0.5).distanceTo(shoulder) < 1e-10);
          assert.ok(point(side + '-thigh', 0.5).distanceTo(point(side + '-shin', -0.5)) < 1e-10);
          assert.ok(point(side + '-upper-arm', 0.5).distanceTo(point(side + '-forearm', -0.5)) < 1e-10);
          assert.ok(point(side + '-shin', 0.5).distanceTo(point(side + '-ski')) < 1e-10);
        }
      }
    });
    assert.ok(sawRebound);
  });
}

test('a tumble drives the torso and both skis from independent interpolated joint values', () => {
  const scene = new Group();
  const place = createSkier(scene);
  const root = scene.children[0];
  const torso = scene.getObjectByName('upper-body');
  const skis = ['left-ski', 'right-ski'].map(name => scene.getObjectByName(name));
  const localPoint = (part, x, y) => part.localToWorld(new Vector3(x, y, 0)).sub(root.position);
  const bodyPoints = () => [localPoint(torso, 0, 0), localPoint(torso, 0, 0.49),
    ...skis.map(ski => localPoint(ski, 0, 0))];
  let checked = 0;
  const run = simulateFall(defaultHill, false, ({ state, previous }) => {
    if (state.phase !== 12 || previous.phase !== 12) return;
    const { animation } = state;
    const before = previous.animation;
    if (Math.abs(animation.yaw - animation.secondYaw) < 0.05) return;
    place(state, previous, 0);
    const first = bodyPoints();
    place(state, previous, 1);
    const last = bodyPoints();
    place(state, previous, 0.5);
    for (const [index, actual] of bodyPoints().entries()) {
      assert.ok(actual.distanceTo(first[index].lerp(last[index], 0.5)) < 0.0001);
    }
    for (const [index, ski] of skis.entries()) {
      const pitchKey = index ? 'secondSurfaceAngle' : 'firstSurfaceAngle';
      const yawKey = index ? 'secondYaw' : 'yaw';
      const pitch = MathUtils.lerp(before[pitchKey], animation[pitchKey], 0.5);
      const yaw = MathUtils.lerp(before[yawKey], animation[yawKey], 0.5);
      const expected = new Vector3(Math.cos(yaw) * Math.cos(pitch), Math.sin(pitch),
        (index ? 1 : -1) * Math.sin(yaw)).normalize();
      const actual = localPoint(ski, 1, 0).sub(localPoint(ski, 0, 0)).normalize();
      assert.ok(actual.distanceTo(expected) < 1e-10);
    }
    checked++;
  });
  assert.ok(checked > 0);
  assert.deepEqual([run.result.distance, run.result.contactTick, run.state.tick], [Math.fround(80.69), 761, 1202]);
});

test('a rebounding skier clears the landing line without a step in torso height', () => {
  const hill = hills.find(hill => hill.kPoint === 95);
  const scene = new Group();
  const place = createSkier(scene);
  const track = createSnowTrack(hill);
  const torso = scene.getObjectByName('upper-body');
  const point = new Vector3();
  let checked = false;
  simulateFall(hill, false, run => {
    if (run.state.tick !== 815) return;
    place(run.state, run.previous, 0.5625, track);
    const before = torso.getWorldPosition(point).y;
    place(run.state, run.previous, 0.59375, track);
    const after = torso.getWorldPosition(point).y;
    assert.ok(Math.abs(after - before) < 0.006);
    checked = true;
  });
  assert.ok(checked);
});

function earlyFallAt(hill, tick) {
  const lip = hill.geometry.takeoffX;
  const run = createRun(hill, 502);
  let held = 0;
  let jumped = false;
  while (run.state.tick < tick && run.phase !== 'finished') {
    const buttons = Number(!jumped && run.state.phase === 3 && run.state.motion.x >= lip - 40);
    jumped ||= buttons === 1;
    run.step({ buttons, dx: 0, dy: 0, buttonChanges: held === buttons ? [] : [buttons] });
    held = buttons;
  }
  assert.equal(run.result.fell, true);
  assert.equal(run.result.distance, 0);
  assert.equal(run.state.tick, tick);
  return run;
}

test('a contact edge at the knee does not jerk the ski binding up', () => {
  const hill = hills.find(hill => hill.kPoint === 60);
  const run = earlyFallAt(hill, 476);
  const scene = new Group();
  const place = createSkier(scene);
  const track = createSnowTrack(hill);
  const ski = scene.getObjectByName('left-ski');
  const point = new Vector3();
  place(run.state, run.previous, 0.116, track);
  const before = ski.getWorldPosition(point).y;
  place(run.state, run.previous, 0.11605, track);
  const after = ski.getWorldPosition(point).y;
  assert.ok(Math.abs(after - before) < 0.001);
});

function checkLipEdges(scene, track) {
  const lip = track.inrun.max;
  const height = track.topAt(lip);
  const from = new Vector3();
  const to = new Vector3();
  let crossings = 0;
  scene.traverse(part => {
    if (!part.isMesh) return;
    const vertices = part.geometry.getAttribute('position');
    for (let index = 0; index < vertices.count; index++) {
      from.fromBufferAttribute(vertices, index).applyMatrix4(part.matrixWorld);
      assert.ok(from.y >= track.topAt(from.x), `mesh vertex at x=${from.x}, y=${from.y}`);
    }
    const indices = part.geometry.index;
    for (let start = 0; start < indices.count; start += 3) {
      for (let edge = 0; edge < 3; edge++) {
        from.fromBufferAttribute(vertices, indices.getX(start + edge)).applyMatrix4(part.matrixWorld);
        to.fromBufferAttribute(vertices, indices.getX(start + (edge + 1) % 3)).applyMatrix4(part.matrixWorld);
        if ((from.x <= lip) === (to.x <= lip)) continue;
        from.lerp(to, (lip - from.x) / (to.x - from.x));
        assert.ok(from.y >= height, `mesh edge at x=${from.x}, y=${from.y}`);
        crossings++;
      }
    }
  });
  return crossings;
}

test('mesh edges clear the takeoff lip after an early takeoff falls back onto the inrun', () => {
  const hill = hills.find(hill => hill.kPoint === 200);
  const run = earlyFallAt(hill, 617);
  const scene = new Group();
  const track = createSnowTrack(hill);
  createSkier(scene)(run.state, run.previous, 0.75, track);
  scene.updateMatrixWorld(true);
  assert.ok(checkLipEdges(scene, track) > 0);
});

for (const [k, crossing, bindingHeights] of [
  [60, 477, [7.2894641452, 7.3054465861]],
  [75, 505, [7.3696027903, 7.3529031012]],
]) {
  test(`K${k} releases shin support at the lip without a pitch snap or binding lift`, () => {
    const hill = hills.find(hill => hill.kPoint === k);
    const run = earlyFallAt(hill, crossing - 2);
    const scene = new Group();
    const place = createSkier(scene);
    const track = createSnowTrack(hill);
    const skis = ['left-ski', 'right-ski'].map(name => scene.getObjectByName(name));
    const point = new Vector3();
    const subdivisions = 512;
    const totals = [0, 0];
    let crossings = 0;

    for (let tick = crossing - 2; tick <= crossing + 2; tick++) {
      if (run.state.tick < tick) run.step({ buttons: 0, dx: 0, dy: 0, buttonChanges: [] });
      if (tick === crossing) {
        const lip = track.inrun.max;
        assert.ok(run.previous.motion.x <= lip && run.state.motion.x > lip);
      }
      let previousPitch;
      for (let sample = 0; sample <= subdivisions; sample++) {
        const alpha = sample / subdivisions;
        place(run.state, run.previous, alpha, track);
        scene.updateMatrixWorld(true);
        const pitch = skis.map(ski => ski.rotation.z);
        for (const [side, ski] of skis.entries()) {
          if (previousPitch) {
            assert.ok(Math.abs(pitch[side] - previousPitch[side]) < 0.01, `tick ${tick}, ski ${side}, alpha ${alpha}`);
          }
          totals[side] += ski.getWorldPosition(point).y;
        }
        previousPitch = pitch;
        crossings += checkLipEdges(scene, track);
      }
    }

    assert.ok(crossings > 0);
    for (const [side, sum] of totals.entries()) {
      assert.ok(sum / (5 * (subdivisions + 1)) <= bindingHeights[side] + 1e-7);
    }
  });
}

test('K200 releases both skis over the lip with smoother pitch and lower height', () => {
  const hill = hills.find(hill => hill.kPoint === 200);
  const run = earlyFallAt(hill, 618);
  const scene = new Group();
  const place = createSkier(scene);
  const track = createSnowTrack(hill);
  const skis = ['left-ski', 'right-ski'].map(name => scene.getObjectByName(name));
  const lip = track.inrun.max;
  const surface = track.topAt(lip);
  const point = new Vector3();
  assert.ok(run.previous.motion.x < lip && lip < run.state.motion.x);
  assert.deepEqual([run.previous.motion.airborne, run.state.motion.airborne], [false, true]);

  const subdivisions = 1000;
  let crossings = 0;
  let meanBinding = 0;
  let meanTip = 0;
  let previousPitch;
  for (let index = 0; index <= subdivisions; index++) {
    const alpha = index / subdivisions;
    place(run.state, run.previous, alpha, track);
    scene.updateMatrixWorld(true);
    const pitch = skis.map(ski => ski.rotation.z);
    if (previousPitch) {
      for (const [side, angle] of pitch.entries()) {
        assert.ok(Math.abs(angle - previousPitch[side]) < 0.014, `ski ${side}, alpha ${alpha}`);
      }
    }
    previousPitch = pitch;
    const left = skis[0];
    const binding = left.getWorldPosition(point).y - surface;
    assert.ok(binding < 0.11, `left binding height at alpha ${alpha}`);
    meanBinding += binding;
    meanTip += left.localToWorld(point.set(1.67, 0, 0)).y - surface;
    crossings += checkLipEdges(scene, track);
  }
  assert.ok(crossings > 0);
  // The maximum pitch step used to be 0.2065 radians. The left binding and
  // tip must also stay below their old mean heights relative to the lip.
  assert.ok(meanBinding / (subdivisions + 1) < 0.1172);
  assert.ok(meanTip / (subdivisions + 1) < -0.3861);
  place(run.state, run.previous, 1);
  assert.deepEqual(previousPitch, skis.map(ski => ski.rotation.z));
});

test('K85 clears the lip progressively with the left ski almost sideways', () => {
  const hill = hills.find(hill => hill.kPoint === 85);
  const run = earlyFallAt(hill, 518);
  const scene = new Group();
  const place = createSkier(scene);
  const track = createSnowTrack(hill);
  const ski = scene.getObjectByName('left-ski');
  const point = new Vector3();
  const subdivisions = 1024;
  let totalBinding = 0;
  let totalTip = 0;
  let peakBinding = -Infinity;
  let crossings = 0;
  let checkedReleaseYaw = false;
  let lastPitch, lastYaw, lastTickPitch;

  for (let tick = 518; tick <= 522; tick++) {
    if (run.state.tick < tick) run.step({ buttons: 0, dx: 0, dy: 0, buttonChanges: [] });
    for (let index = 0; index <= subdivisions; index++) {
      const alpha = index / subdivisions;
      place(run.state, run.previous, alpha, track);
      scene.updateMatrixWorld(true);
      if (lastPitch !== undefined) {
        assert.ok(Math.abs(ski.rotation.z - lastPitch) < 0.0015, `pitch at tick ${tick}, alpha ${alpha}`);
        assert.ok(Math.abs(ski.rotation.y - lastYaw) < 0.0015, `yaw at tick ${tick}, alpha ${alpha}`);
      }
      lastPitch = ski.rotation.z;
      lastYaw = ski.rotation.y;
      const binding = ski.getWorldPosition(point).y;
      totalBinding += binding;
      peakBinding = Math.max(peakBinding, binding);
      totalTip += ski.localToWorld(point.set(1.67, 0, 0)).y;
      crossings += checkLipEdges(scene, track);
    }
    if (lastTickPitch !== undefined) {
      assert.ok(Math.abs(ski.rotation.z - lastTickPitch) < MathUtils.degToRad(16.5));
    }
    lastTickPitch = ski.rotation.z;
    if (run.previous.motion.x <= track.inrun.max && run.state.motion.x > track.inrun.max) {
      place(run.state, run.previous, 1);
      assert.ok(Math.abs(lastYaw - ski.rotation.y) < MathUtils.degToRad(3));
      checkedReleaseYaw = true;
    }
  }

  assert.ok(crossings > 0);
  assert.ok(checkedReleaseYaw);
  const samples = 5 * (subdivisions + 1);
  assert.ok(peakBinding <= 8.18263884);
  assert.ok(totalBinding / samples <= 8.08678078);
  assert.ok(totalTip / samples < 7.21);
  place(run.state, run.previous, 1);
  assert.equal(lastPitch, ski.rotation.z);
  assert.equal(lastYaw, ski.rotation.y);
});
