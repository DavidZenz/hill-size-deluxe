import { stepAirborne } from './airborne.mjs';
import { stepFinlandMotion } from './inrun.mjs';
import { differingFields } from './takeoff-sweep-compare.mjs';
import { stepWind } from './wind.mjs';

const motionFields = {
  x: 'x', height: 'height', velocityX: 'vx', velocityDown: 'vy_down',
  speed: 'p525c', previousGroundX: 'p524c', initialHeight: 'p5288', initialSpeed: 'p528c',
  energyLoss: 'p5294', impactSpeed: 'p5299', impactAngle: 'p529d',
  bodyForce: 'f5274', firstForce: 'f5278', secondForce: 'f527c', upwardForce: 'f5280', dragForce: 'f5284',
};

export const recordedMotionFields = [
  'tick', 'airborne', 'mass', 'dt', 'pose', 'p52aa', 'body_scale', 'angle1', 'angle2', 'p4c84', 'p4c88',
  'release_pending', 'surface_angle', 'p457e', 'wind_x', 'wind_y', 'wind_scale', 'wind_magnitude', 'wind_angle',
  'rng', 'result_latch', ...Object.values(motionFields),
];

export function recordedMotionState(row) {
  return {
    ...Object.fromEntries(Object.entries(motionFields).map(([key, name]) => [key, row[name]])),
    mass: row.mass, timeStep: row.dt, impulseX: row.p4c84, impulseUp: row.p4c88,
    airborne: Boolean(row.airborne), releasePending: Boolean(row.release_pending), surfaceAngle: row.surface_angle,
  };
}

export function recordedWindState(row) {
  return {
    x: row.wind_x, y: row.wind_y, variation: row.wind_scale, speed: row.wind_magnitude,
    angle: row.wind_angle, seed: row.rng,
  };
}

// Inside an airborne segment the force integration needs no terrain query.
// Ground and contact steps receive the observed surface at their endpoint.
function stepOnRecordedSurface(motion, row, takeoffX) {
  const surfaceAngle = row.surface_angle;
  if (motion.airborne && row.airborne) {
    return { ...motion, ...stepAirborne(motion), surfaceAngle, touchedGround: false };
  }
  const height = () => row.height;
  return stepFinlandMotion(motion, {
    takeoffX, inrunHeight: height, landingHeight: height, surfaceHeight: height, surfaceAngle: () => surfaceAngle,
  });
}

// Carry the computed motion forward from the gate release. DOS provides the
// preceding controller state and the measured surface for ground and contact steps.
export function compareRecordedMotion(rows) {
  let previous = rows[0];
  let motion = recordedMotionState(previous);
  const counts = { surface: 0, airborne: 0, release: 0, contact: 0 };
  for (const row of rows.slice(1)) {
    if (row.tick !== previous.tick + 1) throw new Error(`Missing DOS motion sample at tick ${previous.tick + 1}`);
    const wind = stepWind(recordedWindState(previous), row.tick);
    const driver = {
      ...motion, mass: previous.mass, timeStep: previous.dt, pose: previous.pose, groundAnimation: previous.p52aa,
      bodyScale: previous.body_scale, firstSurfaceAngle: previous.angle1, secondSurfaceAngle: previous.angle2,
      impulseX: previous.p4c84, impulseUp: previous.p4c88, airborne: Boolean(previous.airborne),
      releasePending: Boolean(previous.release_pending), surfaceAngle: previous.surface_angle,
      windSpeed: wind.speed, windAngle: wind.angle,
    };
    const stayedAirborne = previous.airborne && row.airborne;
    const contact = Boolean(previous.airborne && !row.airborne);
    if (stayedAirborne) counts.airborne++;
    else if (contact) counts.contact++;
    else if (row.airborne) counts.release++;
    else counts.surface++;
    motion = stepOnRecordedSurface(driver, row, previous.p457e);

    const predicted = Object.fromEntries(Object.entries(motionFields).map(([key, name]) => [name, motion[key]]));
    if (!stayedAirborne) delete predicted.height;
    Object.assign(predicted, { airborne: Number(motion.airborne), wind_x: wind.x, wind_y: wind.y,
      wind_magnitude: wind.speed, wind_angle: wind.angle });
    const differences = differingFields(predicted, row);
    if (motion.touchedGround !== contact) differences.push({ field: 'touchedGround', dos: contact, simulator: motion.touchedGround });
    if (differences.length) return { counts, firstDifference: { tick: row.tick, differences } };
    previous = row;
  }
  return { counts, firstDifference: null };
}
