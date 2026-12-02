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
import { makeFinlandImpactProbe, makeFinlandStressProbe, makeSingleButtonTakeoffProbe } from './replay.mjs';

const archive = new URL('./fixtures/finland-k105-skier-pose-dos.json.gz', import.meta.url);
const { columns, cases, replaySha256 } = JSON.parse(gunzipSync(readFileSync(archive)));
const heightArchive = new URL('./fixtures/finland-k105-fall-screen-y-dos.json.gz', import.meta.url);
const fallHeightsArchive = new URL('./fixtures/finland-k105-fall-heights-dos.json.gz', import.meta.url);
const replay = readFileSync(new URL('../EXAMPLE.RPL', import.meta.url));
assert.equal(createHash('sha256').update(replay).digest('hex'), replaySha256);
const heightObjects = ['upper-body', 'head', 'left-ski', 'right-ski', 'left-ski', 'right-ski'];
const heightScale = 14 * 200 / 240;
const heightAnchor = 87;
const fallProbes = [
  [1, 'impact', () => makeFinlandImpactProbe(replay, 1)],
  [2, 'landing timing', () => makeFinlandImpactProbe(replay, 2)],
  [3, 'posture mismatch', () => makeFinlandImpactProbe(replay, 3)],
  [4, 'unprepared landing', () => makeSingleButtonTakeoffProbe(replay)],
  [5, 'missed takeoff', () => makeFinlandStressProbe(replay, 'missed-takeoff')],
];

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
  const track = createSnowTrack({ geometry: finlandK105, finishX: 280 });
  const scene = new Group();
  const place = createSkier(scene);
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
        const localHeight = (heightAnchor - pixel) / heightScale + observed.offset + 0.5 * z;
        assert.ok(Math.abs(localHeight - y) <= 0.5 / heightScale + 1e-8);
        return frame.motion.height + localHeight - finlandK105.landingHeight(frame.motion.x + x);
      });
      const rendered = () => heightObjects.map((name, index) => {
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
        // A rigid ski can pivot about its binding once a tip touches the snow.
        if (index < 4) assert.ok(split[index] <= uniform[index] + 1e-8, `tick ${frame.tick}, ${points[index]} rose`);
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

const dosHeights = JSON.parse(gunzipSync(readFileSync(fallHeightsArchive)));
assert.equal(dosHeights.replaySha256, replaySha256);
for (const [type, name, makeProbe] of fallProbes) {
  test(`Finland ${name} fall stays closer to DOS heights at touchdown and through rebound`, () => {
    const bytes = makeProbe();
    const { rows, contactTick, stopTick, replaySha256: probeSha, eventTicks, baselineError,
      baselineEventBindingError, baselineReboundError, reboundSamples } = dosHeights.cases[type];
    assert.equal(createHash('sha256').update(bytes).digest('hex'), probeSha);
    const events = new Set(eventTicks.flatMap(tick => [tick - 2, tick - 1, tick, tick + 1, tick + 2]));
    const track = createSnowTrack({ geometry: finlandK105, finishX: 280 });
    const scene = new Group();
    const place = createSkier(scene);
    const objects = heightObjects.map(object => scene.getObjectByName(object));
    const skis = objects.slice(2, 4);
    const meshes = [];
    scene.traverse(part => { if (part.isMesh) meshes.push(part); });
    const vertex = new Vector3();
    const totals = objects.map(() => 0);
    const eventTotals = objects.map(() => 0);
    const reboundTotals = objects.map(() => 0);
    const actualEvents = [];
    let eventSamples = 0;
    let checkedRebounds = 0;
    let checked = 0;
    let previous;

    for (const frame of completeReplay(bytes)) {
      if (frame.tick < contactTick) {
        previous = frame;
        continue;
      }
      const { motion } = frame;
      const row = Object.fromEntries(dosHeights.columns.map((key, index) => [key, rows[checked][index]]));
      const message = `tick ${frame.tick}`;
      assert.deepEqual([frame.tick, frame.phase, motion.x, motion.height, Number(motion.airborne), Number(motion.releasePending ?? 0)],
        [row.tick, row.phase, row.x, row.height, row.airborne, row.release_pending], message);
      if (checked === 0) assert.equal(frame.animation.impact.fallType, type);
      if (checked === 0 || motion.touchedGround || motion.airborne !== previous.motion.airborne
          || (motion.releasePending && !previous.motion.releasePending)) actualEvents.push(frame.tick);

      place(frame, previous, 1);
      const bearings = skis.map(ski => ski.rotation.y);
      for (const alpha of [0.5, 1]) {
        place(frame, previous, alpha, track);
        scene.updateMatrixWorld(true);
        for (const part of meshes) {
          const positions = part.geometry.getAttribute('position');
          for (let index = 0; index < positions.count; index++) {
            vertex.fromBufferAttribute(positions, index).applyMatrix4(part.matrixWorld);
            assert.ok(vertex.y >= track.topAt(vertex.x), `${message}, interpolation ${alpha}, ${part.name}`);
          }
        }
      }
      assert.deepEqual(skis.map(ski => ski.rotation.y), bearings, message);

      const nativePoint = name => new Vector3(row[name + '_forward'], row[name + '_height'], row[name + '_lateral']);
      const nearEvent = events.has(frame.tick);
      const duringRebound = motion.airborne || (nearEvent && frame.tick > contactTick + 2);
      if (nearEvent) eventSamples++;
      if (duringRebound) checkedRebounds++;
      for (const [index, name] of dosHeights.points.entries()) {
        const point = nativePoint(name);
        const height = (heightAnchor - row[name + '_screen_y']) / heightScale + row.draw_offset_height + 0.5 * point.z;
        assert.ok(Math.abs(height - point.y) <= 0.5 / heightScale + 1e-8, `${message}, ${name}`);
        const target = row.height + height - finlandK105.landingHeight(row.x + point.x);
        const reach = index >= 4 ? point.distanceTo(nativePoint(dosHeights.points[index - 2])) : 0;
        const position = objects[index].localToWorld(vertex.set(reach, 0, 0));
        const error = Math.abs(position.y - track.topAt(position.x) - target);
        totals[index] += error;
        if (nearEvent) eventTotals[index] += error;
        if (duringRebound) reboundTotals[index] += error;
      }
      checked++;
      previous = frame;
    }

    assert.equal(previous.tick, stopTick);
    assert.equal(checked, rows.length);
    assert.equal(checkedRebounds, reboundSamples);
    assert.deepEqual(actualEvents, eventTicks);
    for (const [index, total] of totals.entries()) {
      assert.ok(total / checked < baselineError[index], dosHeights.points[index] + ' mean error');
    }
    for (const [index, baseline] of baselineEventBindingError.entries()) {
      assert.ok(eventTotals[index + 2] / eventSamples < baseline * 0.7, `binding ${index + 1} near contact or rebound`);
    }
    for (const [name, baseline] of Object.entries(baselineReboundError)) {
      const error = reboundTotals[dosHeights.points.indexOf(name)] / checkedRebounds;
      assert.ok(error < 0.98 * baseline, `${name} rebound error ${error} vs ${baseline}`);
    }
  });
}

function readLipSamples(rows, columns, lipTick) {
  const samples = rows.map(row => Object.fromEntries(columns.map((field, index) => [field, row[index]])));
  for (const [index, frame] of samples.entries()) {
    assert.equal(frame.tick, samples[0].tick + index);
    for (const point of [frame.tail1, frame.tip1, frame.tail2, frame.tip2]) {
      const [, height, lateral, pixel] = point;
      const projected = (heightAnchor - pixel) / heightScale + frame.drawOffsetHeight + 0.5 * lateral;
      assert.ok(Math.abs(height - projected) <= 0.5 / heightScale + 1e-8);
    }
  }
  const release = samples.findIndex(frame => frame.tick === lipTick);
  const [before, crossing, after] = samples.slice(release - 1, release + 2);
  assert.ok(before.offsetFromLip < 0 && crossing.offsetFromLip > 0);
  return [before, crossing, after];
}

function skiPitch(tail, tip) {
  return Math.atan2(tip[1] - tail[1], Math.hypot(tip[0] - tail[0], tip[2] - tail[2]));
}

test('Russia K200 DOS ski pitch advances through the inrun lip in small increments', () => {
  const { rows, columns, lipTick } = JSON.parse(readFileSync(new URL('./fixtures/russia-k200-lip-dos.json', import.meta.url)));
  const [before, crossing, after] = readLipSamples(rows, columns, lipTick);
  assert.deepEqual([before.airborne, crossing.airborne, after.airborne], [0, 1, 1]);
  for (const side of [1, 2]) {
    const [ground, air, next] = [before, crossing, after].map(frame => skiPitch(frame['tail' + side], frame['tip' + side]));
    assert.ok(ground - air > 0.005 && ground - air < 0.006);
    assert.ok(air - next > 0.005 && air - next < 0.006);
  }
});

test('the other 31 DOS hills show small ski pitch changes on the lip-crossing tick', () => {
  const archive = new URL('./fixtures/dos-early-fall-lips.json.gz', import.meta.url);
  const { cases, columns } = JSON.parse(gunzipSync(readFileSync(archive)));
  assert.equal(new Set(cases.map(item => item.hillId)).size, 31);
  assert.ok(cases.every(item => item.hillId !== 30));
  for (const { k, rows, lipTick, contactTick } of cases) {
    assert.equal(rows.length, 13);
    assert.ok(contactTick < lipTick);
    const [before, crossing] = readLipSamples(rows, columns, lipTick);
    for (const side of [1, 2]) {
      const pitch = frame => skiPitch(frame['tail' + side], frame['tip' + side]);
      const change = (pitch(crossing) - pitch(before)) * 180 / Math.PI;
      assert.ok(Math.abs(change) < 1.25, `DOS K${k}, ski ${side}, pitch step ${change}`);
      if (k === 60) {
        assert.deepEqual([before.airborne, crossing.airborne], [0, 1]);
        assert.ok(change < -0.8 && change > -0.82);
      }
    }
  }
});

test('Kazakhstan K85 keeps a nearly transverse ski at its steep pitch over the lip', () => {
  const archive = new URL('./fixtures/kazakhstan-k85-sideways-lip-dos.json', import.meta.url);
  const { rows, columns, lipTick } = JSON.parse(readFileSync(archive));
  const samples = readLipSamples(rows, columns, lipTick);
  assert.deepEqual(samples.map(frame => frame.airborne), [1, 1, 1]);
  const pitch = samples.map(frame => skiPitch(frame.tail2, frame.tip2) * 180 / Math.PI);
  const yaw = samples.map(({ tail2, tip2 }) => Math.atan2(tip2[2] - tail2[2], tip2[0] - tail2[0]) * 180 / Math.PI);
  assert.ok(pitch.every(angle => angle > -45.3 && angle < -45));
  assert.ok(yaw.every(angle => angle > -91 && angle < -90.5));
  assert.ok(pitch[0] - pitch[1] > 0.07 && pitch[0] - pitch[1] < 0.08);
  assert.ok(Math.abs(yaw[0] - yaw[1]) < 0.05);
});

test('Finland rebounds preserve smooth body and ski heights between the DOS frames', () => {
  const columns = Object.fromEntries(dosHeights.columns.map((key, index) => [key, index]));
  const track = createSnowTrack({ geometry: finlandK105, finishX: 280 });
  const scene = new Group();
  const place = createSkier(scene);
  const objects = heightObjects.map(name => scene.getObjectByName(name));
  const meshes = [];
  scene.traverse(part => { if (part.isMesh) meshes.push(part); });
  const vertex = new Vector3();
  const subdivisions = 256;
  const measured = [0, 1, 4, 5]; // Hips, helmet and both ski tips.
  const rotating = [objects[0], objects[2], objects[3]];
  const angleDelta = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
  let releases = 0;
  let endpointCount = 0;
  let excessHeight = 0;

  for (const [type, , makeProbe] of fallProbes) {
    const { rows, contactTick } = dosHeights.cases[type];
    const endpoints = new Set();
    const window = new Set();
    for (let index = 1; index < rows.length; index++) {
      if (!rows[index][columns.airborne] || rows[index - 1][columns.airborne]) continue;
      const release = rows[index][columns.tick];
      releases++;
      for (let offset = -2; offset <= 2; offset++) {
        window.add(release + offset);
        if (Math.abs(offset) <= 1) endpoints.add(release + offset);
      }
    }
    let previous;
    for (const frame of completeReplay(makeProbe())) {
      if (window.has(frame.tick)) {
        const readPose = row => {
          const points = dosHeights.points.map(name => new Vector3(
            row[columns[name + '_forward']], row[columns[name + '_height']], row[columns[name + '_lateral']]));
          return {
            reaches: [0, 0, 0, 0, points[4].distanceTo(points[2]), points[5].distanceTo(points[3])],
            heights: points.map(point => row[columns.height] + point.y
              - finlandK105.landingHeight(row[columns.x] + point.x)),
          };
        };
        const from = readPose(rows[frame.tick - contactTick - 1]);
        const to = readPose(rows[frame.tick - contactTick]);
        const [startAngles, endAngles] = [0, 1].map(alpha => {
          place(frame, previous, alpha);
          return rotating.map(part => part.rotation.z);
        });
        let last;
        let lastAngles;
        for (let index = 0; index <= subdivisions; index++) {
          const alpha = index / subdivisions;
          place(frame, previous, alpha, track);
          scene.updateMatrixWorld(true);
          const heights = objects.map((object, limb) => {
            const reach = from.reaches[limb] + alpha * (to.reaches[limb] - from.reaches[limb]);
            const point = object.localToWorld(vertex.set(reach, 0, 0));
            return point.y - track.topAt(point.x);
          });
          const angles = rotating.map(part => part.rotation.z);
          let clearance = Infinity;
          for (const part of meshes) {
            const positions = part.geometry.getAttribute('position');
            for (let position = 0; position < positions.count; position++) {
              vertex.fromBufferAttribute(positions, position).applyMatrix4(part.matrixWorld);
              clearance = Math.min(clearance, vertex.y - track.topAt(vertex.x));
            }
          }
          assert.ok(clearance >= 0, `fall ${type}, tick ${frame.tick}, alpha ${alpha}, clearance ${clearance}`);
          if (last) {
            for (const limb of measured) {
              const nativeStep = (to.heights[limb] - from.heights[limb]) / subdivisions;
              const error = Math.abs(heights[limb] - last[limb] - nativeStep);
              assert.ok(error < 0.001, `fall ${type}, tick ${frame.tick}, alpha ${alpha}, ${heightObjects[limb]}, step error ${error}`);
            }
            for (const [part, angle] of angles.entries()) {
              const nativeStep = angleDelta(startAngles[part], endAngles[part]) / subdivisions;
              const error = Math.abs(angleDelta(lastAngles[part], angle) - nativeStep);
              assert.ok(error < 0.0007, `fall ${type}, tick ${frame.tick}, alpha ${alpha}, ${rotating[part].name}, angle error ${error}`);
            }
          }
          last = heights;
          lastAngles = angles;
        }
        if (endpoints.has(frame.tick)) {
          endpointCount++;
          for (const limb of measured) excessHeight += Math.max(0, last[limb] - to.heights[limb]);
        }
      }
      previous = frame;
    }
  }
  assert.equal(releases, 26);
  assert.equal(endpointCount, 78);
  // Measure the excess over the native landmarks on both sides of release.
  assert.ok(excessHeight / (endpointCount * measured.length) < 0.319);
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
