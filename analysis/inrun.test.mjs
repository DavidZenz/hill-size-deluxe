import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createFinlandMotion, stepFinlandMotion } from "./inrun.mjs";
import { takeoffX } from "./finland-k105.mjs";

test("the stationary jumper stays on the ramp until the start command", () => {
  const gate = createFinlandMotion();
  const next = stepFinlandMotion(gate);
  assert.equal(next.x, 10);
  assert.equal(next.height, 210);
  assert.equal(next.velocityX, 0);
  assert.equal(next.airborne, false);
  assert.equal(next.touchedGround, false);
});

test("an early release consumes both impulse components exactly once", () => {
  const gate = createFinlandMotion();
  const first = stepFinlandMotion({
    ...gate, releasePending: true, impulseX: 30, impulseUp: 60,
  });
  assert.equal(first.x, gate.x);
  assert.equal(first.airborne, true);
  assert.equal(first.releasePending, false);
  assert.equal(first.velocityX, 0.5);
  assert.equal(first.velocityDown, -1);
  assert.equal(first.impulseX, 0);
  assert.equal(first.impulseUp, 0);
  const second = stepFinlandMotion(first);
  assert.equal(second.airborne, true);
  assert.ok(second.height > first.height);
  assert.ok(second.velocityX <= first.velocityX);
});

test("Finland replay motion from the gate through first ground contact", () => {
  const path = new URL("./fixtures/finland-k105-example.csv", import.meta.url);
  const [header, ...lines] = readFileSync(path, "utf8").trim().split(/\r?\n/);
  const names = header.split(",");
  const samples = lines.map(line => Object.fromEntries(
    line.split(",").map((value, index) => [names[index], Number(value)]),
  ));
  let motion = createFinlandMotion();
  let previous = samples[0];
  let steps = 0;

  // The component under test owns position, velocity, slope energy, lip release
  // and contact. Capture supplies control and environment inputs at its boundary.
  for (const sample of samples.slice(1)) {
    assert.equal(sample.tick, previous.tick + 1);
    motion = stepFinlandMotion({
      ...motion,
      windSpeed: sample.wind_magnitude, windAngle: sample.wind_angle,
      bodyScale: previous.body_scale, pose: previous.pose, groundAnimation: previous.p52aa,
      firstSurfaceAngle: previous.angle1, secondSurfaceAngle: previous.angle2,
    });
    if (previous.phase === 1 && sample.phase === 2) {
      motion.initialSpeed = 1;
      motion.speed = 1;
    }
    if (sample.phase === 4 && motion.x < takeoffX) {
      const progress = (previous.p52b0 / 1.08 - 0.5) / 0.5;
      const impulse = Math.fround(
        (sample.left + sample.right) * 1275 * motion.timeStep * Math.cos(progress * Math.PI / 2),
      );
      motion.impulseX = Math.fround(motion.impulseX - Math.sin(motion.surfaceAngle) * impulse);
      motion.impulseUp = Math.fround(motion.impulseUp + Math.cos(motion.surfaceAngle) * impulse);
    }
    const expected = {
      x: sample.x, height: sample.height, previousGroundX: sample.p524c,
      velocityX: sample.vx, velocityDown: sample.vy_down,
      surfaceAngle: sample.surface_angle, airborne: Boolean(sample.airborne),
      initialSpeed: sample.p528c, initialHeight: sample.p5288,
      speed: sample.p525c, energyLoss: sample.p5294,
      impulseX: sample.p4c84, impulseUp: sample.p4c88,
      impactAngle: sample.p529d, impactSpeed: sample.p5299,
    };
    for (const [key, value] of Object.entries(expected)) {
      assert.equal(motion[key], value, `tick ${sample.tick}, ${key}`);
    }
    steps++;
    if (motion.touchedGround) {
      assert.equal(sample.tick, 693);
      assert.equal(motion.energyLoss, 0);
      assert.equal(motion.initialHeight, sample.height);
      break;
    }
    previous = sample;
  }
  assert.equal(motion.touchedGround, true);
  assert.equal(steps, 691);
});
