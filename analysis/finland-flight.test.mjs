import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { stepAirborne } from './airborne.mjs';
import { stepFlightControls } from './flight-controls.mjs';
import { stepWind } from './wind.mjs';

// The original supplies starting state, per-tick mouse input, and the two
// surface angles and body scale to isolate the airborne components in this test.
// Wind, pose, wobble, seed, position and velocity carry forward from the rewrite.
test('Finland K105 free flight from tick 349 through 671', () => {
  const fixture = new URL('./fixtures/finland-k105-example.csv', import.meta.url);
  const [header, ...rows] = readFileSync(fixture, 'utf8').trim().split(/\r?\n/);
  const columns = header.split(',');
  const flight = rows.map(row => {
    const values = row.split(',');
    return Object.fromEntries(columns.map((name, i) => [name, Number(values[i])]));
  }).filter(sample => sample.phase === 7);
  assert.equal(flight[0].tick, 349);
  assert.equal(flight.at(-1).tick, 671);
  assert.equal(flight.length, 323);

  const wobble = sample => [sample.wobble1, sample.wobble2, sample.wobble3, sample.wobble4];
  const initial = flight[0];
  let controls = { pose: initial.pose, wobble: wobble(initial), seed: initial.rng };
  let wind = {
    x: initial.wind_x, y: initial.wind_y, variation: initial.wind_scale,
    speed: initial.wind_magnitude, angle: initial.wind_angle, seed: initial.rng,
  };
  let state = {
    x: initial.x, height: initial.height, velocityX: initial.vx, velocityDown: initial.vy_down,
  };
  for (let i = 1; i < flight.length; i++) {
    const prev = flight[i - 1], next = flight[i];
    assert.equal(next.tick, prev.tick + 1);
    wind = stepWind({ ...wind, seed: controls.seed }, next.tick);
    assert.deepEqual([wind.x, wind.y, wind.speed, wind.angle],
      [next.wind_x, next.wind_y, next.wind_magnitude, next.wind_angle], `wind at tick ${next.tick}`);
    state = stepAirborne({
      ...state, timeStep: initial.dt, mass: initial.mass, windSpeed: wind.speed,
      windAngle: wind.angle, pose: controls.pose, bodyScale: prev.body_scale,
      firstSurfaceAngle: prev.angle1, secondSurfaceAngle: prev.angle2,
    });
    controls = stepFlightControls({
      ...controls, seed: wind.seed, motionY: next.motion_y, timeStep: initial.dt,
      windSpeed: wind.speed, windAngle: wind.angle,
    });
    assert.deepEqual([controls.pose, ...controls.wobble, controls.seed],
      [next.pose, ...wobble(next), next.rng], `controls at tick ${next.tick}`);
    assert.deepEqual([state.x, state.height, state.velocityX, state.velocityDown],
      [next.x, next.height, next.vx, next.vy_down], `trajectory at tick ${next.tick}`);
  }
});
