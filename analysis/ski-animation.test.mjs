import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createFinlandAnimation, advanceAnimation } from './ski-animation.mjs';
import { surfaceAngle } from './finland-k105.mjs';
import { playFinlandReplay } from './finland-jump.mjs';
import { makeSingleButtonTakeoffProbe } from './replay.mjs';

function samples(filename) {
  const path = new URL('./fixtures/' + filename, import.meta.url);
  const [header, ...lines] = readFileSync(path, 'utf8').trim().split(/\r?\n/);
  const columns = header.split(',');
  return lines.map(line => Object.fromEntries(line.split(',').map((value, i) => [columns[i], Number(value)])));
}

const fields = {
  firstSurfaceAngle: 'angle1',
  secondSurfaceAngle: 'angle2',
  bodyScale: 'body_scale',
  animationParameter: 'p52b0',
  yaw: 'p52c0',
  secondYaw: 'p52ec',
  template: 'p52aa',
  elapsed: 'p52ac',
};

function checkAnimation(animation, row) {
  for (const [field, column] of Object.entries(fields)) {
    assert.equal(animation[field], row[column], `tick ${row.tick}, ${field}`);
  }
}

test('ski angles, stance, yaw, body scale and template timing through first contact', () => {
  let state = createFinlandAnimation(surfaceAngle(10));
  let lastTick = 1;
  let randomSeed;
  for (const row of samples('finland-k105-example.csv')) {
    assert.equal(row.tick, lastTick + 1);
    state = advanceAnimation(state, {
      phase: row.phase, airborne: Boolean(row.airborne), surfaceAngle: row.surface_angle,
      pose: row.pose, wobble: [row.wobble1, row.wobble2], x: row.x, height: row.height,
      timeStep: row.dt, landingOffset: row.p4c8e,
      landingSide: row.phase >= 8 ? 1 : 0, randomSeed,
      impactSpeed: row.p5299, impactAngle: row.p529d,
    });
    checkAnimation(state, row);
    lastTick = row.tick;
    randomSeed = row.rng;
    if (row.phase === 11 && !row.airborne) break;
  }
  assert.equal(lastTick, 693);
});

test('unprepared impact retains the flight template and slews each ski towards its own yaw', () => {
  const rows = samples('finland-k105-one-button.csv');
  const contact = rows.find(row => row.tick === 529);
  const replay = readFileSync(new URL('../EXAMPLE.RPL', import.meta.url));
  const jump = [...playFinlandReplay(makeSingleButtonTakeoffProbe(replay))].at(-1);
  assert.equal(jump.tick, contact.tick);
  checkAnimation(jump.animation, contact);
  assert.deepEqual(jump.animation.impact, { fallType: contact.p4cb4, penalty: contact.p4caa });
  assert.notEqual(jump.animation.yaw, jump.animation.secondYaw);
});
