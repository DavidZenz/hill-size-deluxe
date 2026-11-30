import { stepAirborne } from "./airborne.mjs";

const single = Math.fround;
// The DOSBox reference loads EXE 0x20b23 (the 80-bit 9.81 literal) as
// binary64 0x40239eb851eb851e. A direct FLD/FSTP guest probe confirmed it.
const gravity = 9.809999999999999;
const rampFriction = single(0.02);
const slopeFriction = single(0.05);

export function createSkiMotion(course) {
  const { startX: x, inrunHeight, surfaceAngle } = course;
  const height = inrunHeight(x);
  const angle = surfaceAngle(x);
  return {
    x, height, previousGroundX: x, surfaceAngle: angle,
    velocityX: 0, velocityDown: 0, speed: 0, energyLoss: 0,
    initialHeight: height, initialSpeed: 0, mass: 60, timeStep: single(1 / 70),
    impulseX: 0, impulseUp: 0, airborne: false, releasePending: false,
    touchedGround: false, impactSpeed: 0, impactAngle: 0, groundAnimation: 0,
    bodyScale: single(0.5), pose: 0, windSpeed: 0, windAngle: 0,
    firstSurfaceAngle: angle, secondSurfaceAngle: angle,
  };
}

// File 0x20bcc–0x20f3c. Mutates the result object local to stepSkiMotion.
function advanceOnSurface(motion, { takeoffX, inrunHeight, landingHeight }) {
  const { x, height, initialHeight, initialSpeed, mass, timeStep } = motion;
  const heading = -motion.surfaceAngle;
  const cos = Math.cos(heading);
  const speed = motion.speed === 0 ? single(0.0001) : motion.speed;
  const friction = x < takeoffX ? rampFriction : slopeFriction;
  const windX = motion.windSpeed * Math.cos(motion.windAngle);
  const relativeSpeed = Math.max(0, single(speed - windX * cos * 0.2));
  const frictionForce = friction * mass * gravity * cos;
  const drag = 0.583 * motion.bodyScale * relativeSpeed * relativeSpeed;
  let loss = single(motion.energyLoss + Math.abs(speed * timeStep * (frictionForce + drag)));
  const animation = motion.groundAnimation;
  if (animation === 8 || animation === 9 || animation === 100) {
    const multiplier = animation === 9 ? 20 : 10;
    loss = single(loss + Math.abs(speed * timeStep * friction * multiplier * mass * gravity * cos));
  }
  const kinetic = 0.5 * mass * initialSpeed * initialSpeed;
  const weight = gravity * mass;
  const available = weight * (initialHeight - height) + kinetic;
  if (loss > available) loss = single(available);
  motion.energyLoss = loss;
  motion.speed = single(Math.sqrt(Math.abs(
    (weight * initialHeight + kinetic - loss - weight * height) * 2 / mass,
  )));
  motion.velocityDown = single(Math.sin(heading) * motion.speed);
  motion.velocityX = single(cos * motion.speed);
  motion.previousGroundX = x;
  // The X update uses the x87 product directly, before velocityX rounding.
  motion.x = single(x + cos * motion.speed * timeStep);
  if (x < takeoffX && motion.x > takeoffX) {
    motion.releasePending = true;
  } else {
    motion.height = motion.x <= takeoffX ? inrunHeight(motion.x) : landingHeight(motion.x);
  }
}

// One physics tick through the terrain check. Supply wind and animation state
// at the start of the tick. Control inputs are consumed afterward by the caller.
export function stepSkiMotion(state, course) {
  const { takeoffX, inrunHeight, landingHeight, surfaceHeight, surfaceAngle } = course;
  const motion = { ...state, touchedGround: false, leftGround: false };
  if (motion.airborne) Object.assign(motion, stepAirborne(state));
  else advanceOnSurface(motion, course);

  // File 0x211dc–0x2134d. These branches use the incoming surface angle,
  // retained even after the airborne branch advances X.
  const { x, height } = motion;
  const terrain = x <= takeoffX ? inrunHeight(x) : landingHeight(x);
  if (height > terrain) {
    if (!motion.airborne) {
      motion.leftGround = true;
      motion.releasePending = true;
    }
  } else if (motion.airborne) {
    motion.energyLoss = 0;
    motion.initialHeight = surfaceHeight(x);
    motion.impactAngle = single(motion.velocityX === 0
      ? Math.PI - motion.surfaceAngle
      : Math.abs(Math.atan(-motion.velocityDown / motion.velocityX) - motion.surfaceAngle));
    motion.impactSpeed = single(Math.sqrt(
      motion.velocityDown * motion.velocityDown + motion.velocityX * motion.velocityX,
    ));
    motion.initialSpeed = single(Math.cos(motion.impactAngle) * motion.impactSpeed);
    motion.speed = motion.initialSpeed;
    motion.height = motion.initialHeight;
    motion.touchedGround = true;
    motion.airborne = false;
  }

  // File 0x2134e–0x213cd. Release consumes accumulated impulse exactly once,
  // using the previous surface angle and the current ground speed.
  if (motion.releasePending) {
    motion.releasePending = false;
    motion.airborne = true;
    const heading = -motion.surfaceAngle;
    motion.velocityDown = single(Math.sin(heading) * motion.speed - motion.impulseUp / motion.mass);
    motion.velocityX = single(Math.cos(heading) * motion.speed + motion.impulseX / motion.mass);
    motion.impulseUp = 0;
    motion.impulseX = 0;
  }
  motion.surfaceAngle = surfaceAngle(x);
  return motion;
}
