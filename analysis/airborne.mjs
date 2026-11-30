// Airborne branch of DSJ 2.10, DSJ.EXE file offsets 0x20f3f–0x211da.
// Units follow the DOS state: height increases upward and velocityDown increases
// downward. Angles are radians. Inputs and returned fields are binary32 stores.
const f32 = Math.fround;
// DOSBox loads the 80-bit literal at EXE 0x20b23 as binary64 0x40239eb851eb851e.
export const gravity = 9.809999999999999;

export function stepAirborne(state) {
  const x = f32(state.x);
  const height = f32(state.height);
  const vx = f32(state.velocityX);
  const vy = f32(state.velocityDown);
  const dt = f32(state.timeStep);
  const mass = f32(state.mass);
  const bodyAngle = 0.35 + f32(state.pose);
  const firstAngle = f32(state.firstSurfaceAngle);
  const secondAngle = f32(state.secondSurfaceAngle);
  const windX = f32(state.windSpeed) * Math.cos(f32(state.windAngle));
  const relativeX = vx - windX;
  const airAngle = f32(
    Math.abs(relativeX) > 0.0001 ? Math.atan(vy / relativeX) : Math.PI / 2,
  );
  const airSpeed = f32(Math.sqrt(relativeX * relativeX + vy * vy));

  const bodyForce = f32(
    1.1 * f32(state.bodyScale) * airSpeed * airSpeed *
      Math.sin(bodyAngle + airAngle) * 0.53,
  );
  const firstForce = f32(
    0.139284 * airSpeed * airSpeed * Math.sin(airAngle + firstAngle),
  );
  const secondForce = f32(
    0.139284 * airSpeed * airSpeed * Math.sin(airAngle + secondAngle),
  );

  // Each projection sum is stored before the game adds the axis-specific term.
  let upwardForce = f32(
    Math.abs(Math.cos(bodyAngle) * bodyForce) +
      Math.abs(Math.cos(firstAngle) * firstForce) +
      Math.abs(Math.cos(secondAngle) * secondForce),
  );
  let dragForce = f32(
    Math.abs(Math.sin(bodyAngle) * bodyForce) +
      Math.abs(Math.sin(firstAngle) * firstForce) +
      Math.abs(Math.sin(secondAngle) * secondForce),
  );
  dragForce = f32(0.1166 * vx * vx + dragForce);
  upwardForce = f32(0.1166 * vy * vy + upwardForce);
  const weight = gravity * mass;
  if (upwardForce > weight) upwardForce = f32(weight);

  const velocityDown = f32(vy + (gravity - upwardForce / mass) * dt);
  const velocityX = f32(vx - (dragForce / mass) * dt);
  return {
    x: f32(x + velocityX * dt),
    height: f32(height - velocityDown * dt),
    velocityX,
    velocityDown,
    airAngle,
    airSpeed,
    bodyForce,
    firstForce,
    secondForce,
    upwardForce,
    dragForce,
  };
}
