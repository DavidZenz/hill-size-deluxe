import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PerspectiveCamera, Vector3 } from 'three';
import { setCameraProjection, setCameraTargets } from './jump-camera.mjs';

test('Follow and Wide retain their gate and in-motion framing', () => {
  const run = { ticks: 0, state: { motion: { x: 40, height: 30 } } };
  const geometry = { takeoffX: 50, inrunHeight: () => 65 };
  const position = new Vector3();
  const target = new Vector3();
  for (const mode of ['follow', 'wide']) {
    setCameraTargets(mode, run, geometry, null, null, 0, position, target);
    assert.deepEqual(position.toArray(), [4, 85, 61]);
    assert.deepEqual(target.toArray(), [37.5, 56, 0]);
  }
  run.ticks = 65;
  setCameraTargets('follow', run, geometry, null, null, 0, position, target);
  assert.deepEqual(position.toArray(), [28, 40, 27]);
  assert.deepEqual(target.toArray(), [52, 25, 0]);
  setCameraTargets('wide', run, geometry, null, null, 0, position, target);
  assert.deepEqual(position.toArray(), [25, 48, 67]);
  assert.deepEqual(target.toArray(), [53, 19, 0]);
});

test('Classic keeps the interpolated jumper at the DOS frame anchor and scale', () => {
  const camera = new PerspectiveCamera(45, 4 / 3, 0.36, 2000);
  const run = {
    state: { motion: { x: 40, height: 30 } },
    previous: { motion: { x: 38, height: 32 } },
  };
  const target = new Vector3();
  setCameraTargets('classic', run, {}, null, null, 0.5, camera.position, target);
  setCameraProjection(camera, 'classic');
  camera.lookAt(target);
  camera.updateMatrixWorld();

  // DOS's 320x200 frame was displayed at 4:3, with non-square pixels.
  const pixel = (x, y) => {
    const point = new Vector3(x, y, 0).project(camera);
    return [160 * (1 + point.x), 100 * (1 - point.y)].map(Math.round);
  };
  assert.deepEqual(pixel(39, 31), [151, 93]);
  assert.deepEqual(pixel(40, 31), [165, 93]);
  assert.deepEqual(pixel(39, 32), [151, 81]);

  setCameraProjection(camera, 'follow');
  assert.equal(camera.view.enabled, false);
  assert.equal(camera.fov, 45);
});

test('First person faces downhill and keeps its near plane above the slope after a fall', () => {
  const camera = new PerspectiveCamera();
  const run = {
    state: {
      motion: { x: 80, height: 20, airborne: true, velocityDown: 7, velocityX: 24 },
      animation: { impact: { fallType: 1 } },
    },
  };
  const track = { topAt: () => 21 };
  const geometry = { surfaceSlope: () => -0.2 };
  const eyes = new Vector3(79, 21.1, 0);
  const target = new Vector3();
  setCameraTargets('first-person', run, geometry, track, eyes, 0, camera.position, target);
  setCameraProjection(camera, 'first-person');
  assert.equal(camera.position.y, 21.35);
  assert.ok(camera.position.y - camera.near > track.topAt(eyes.x));
  assert.ok(target.x > camera.position.x);
  assert.ok(target.y < camera.position.y);
  assert.equal(target.z, camera.position.z);
});
