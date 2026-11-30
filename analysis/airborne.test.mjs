import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { stepAirborne } from "./airborne.mjs";

const stationary = {
  x: 10, height: 100, velocityX: 0, velocityDown: 0,
  timeStep: 1 / 70, mass: 60, windSpeed: 0, windAngle: 0,
  bodyScale: 1, pose: 0, firstSurfaceAngle: 0, secondSurfaceAngle: 0,
};

test("a stationary airborne jumper accelerates down before height is integrated", () => {
  const result = stepAirborne(stationary);
  const dt = Math.fround(stationary.timeStep);
  assert.equal(result.airAngle, Math.fround(Math.PI / 2));
  assert.equal(result.airSpeed, 0);
  assert.equal(result.upwardForce, 0);
  assert.equal(result.dragForce, 0);
  assert.equal(result.velocityDown, Math.fround(9.81 * dt));
  assert.equal(result.height, Math.fround(100 - result.velocityDown * dt));
  assert.equal(result.x, 10);
});

test("horizontal drag and wind-relative airspeed are distinct", () => {
  const result = stepAirborne({
    ...stationary, velocityX: 20, windSpeed: 5, bodyScale: 0,
  });
  assert.equal(result.airSpeed, 15);
  assert.equal(result.airAngle, 0);
  assert.equal(result.dragForce, Math.fround(0.1166 * 20 * 20));
  const dt = Math.fround(stationary.timeStep);
  const expectedVx = Math.fround(20 - result.dragForce / 60 * dt);
  assert.equal(result.velocityX, expectedVx);
  assert.equal(result.x, Math.fround(10 + expectedVx * dt));
});

test("the lift cap stores weight at single precision before acceleration", () => {
  const result = stepAirborne({ ...stationary, velocityX: 100, pose: 0.5 });
  const storedWeight = Math.fround(60 * 9.81);
  assert.equal(result.upwardForce, storedWeight);
  assert.equal(
    result.velocityDown,
    Math.fround((9.81 - storedWeight / 60) * Math.fround(stationary.timeStep)),
  );
});

test("DOS lift and vertical velocity match at and around gravitational equilibrium", () => {
  const fixture = new URL("./fixtures/dos-airborne-lift-cap.json", import.meta.url);
  const { captures, cases } = JSON.parse(readFileSync(fixture, "utf8"));
  assert.deepEqual(captures.map(capture => capture.cycles), [40000, 65000]);
  assert.equal(cases.length, 7);
  for (const { name, input, uncappedLift, output } of cases) {
    assert.deepEqual(stepAirborne(input), output, name);
    const weight = 588.6;
    const capped = uncappedLift > weight ? Math.fround(weight) : uncappedLift;
    assert.equal(output.upwardForce, capped, name);
  }
  const [below, above] = cases;
  assert.equal(below.uncappedLift, 588.5999145507812);
  assert.equal(above.uncappedLift, 588.6000366210938);
  assert.equal(cases.find(({ name }) => name === "near-equilibrium-velocity").output.velocityDown, 8.323500281603411e-17);
});

test("airborne steps reproduce the original Finland K105 replay", (t) => {
  const fixture = new URL("./fixtures/finland-k105-example.csv", import.meta.url);
  const lines = readFileSync(fixture, "utf8").trim().split(/\r?\n/);
  const columns = lines.shift().split(",");
  const samples = lines.map((line) =>
    Object.fromEntries(line.split(",").map((value, i) => [columns[i], Number(value)]))
  );
  let steps = 0;
  let flightState;
  for (let i = 1; i < samples.length; i++) {
    const prev = samples[i - 1];
    const next = samples[i];
    if (next.tick !== prev.tick + 1 || !prev.airborne || !next.airborne) {
      flightState = undefined;
      continue;
    }
    // Seed position and velocity only at the start of each continuous flight span.
    flightState ??= {
      x: prev.x, height: prev.height, velocityX: prev.vx, velocityDown: prev.vy_down,
    };
    // Wind advances before integration. Pose and surface animation advance afterward.
    const result = stepAirborne({
      ...flightState,
      timeStep: prev.dt, mass: prev.mass, windSpeed: next.wind_magnitude,
      windAngle: next.wind_angle, pose: prev.pose, bodyScale: prev.body_scale,
      firstSurfaceAngle: prev.angle1, secondSurfaceAngle: prev.angle2,
    });
    const expected = {
      x: next.x, height: next.height, velocityX: next.vx, velocityDown: next.vy_down,
      bodyForce: next.f5274, firstForce: next.f5278, secondForce: next.f527c,
      upwardForce: next.f5280, dragForce: next.f5284,
    };
    for (const [field, value] of Object.entries(expected)) {
      assert.equal(result[field], value, `tick ${next.tick}, ${field}`);
    }
    flightState = result;
    steps++;
  }
  assert.equal(steps, 343, "the fixture covers tick 349 through tick 692 in the air");
  t.diagnostic(`Matched nine original binary32 fields on each of ${steps} airborne steps.`);
});
