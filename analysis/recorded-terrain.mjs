import { measureRecordedLanding } from './recorded-distance.mjs';

function observedAt(row, x, expectedX, field) {
  if (x !== expectedX || !Number.isFinite(row[field])) {
    throw new Error(`Tick ${row.tick} queried ${field} at X=${x}. DOS sampled X=${expectedX}.`);
  }
  return row[field];
}

export function recordedApproachCourse(row, startX, distanceEvidence) {
  const { p457e: takeoffX, hill_k: kPoint } = row;
  const collisionHeight = x => observedAt(row, x, row.x, 'collision_height');
  return {
    startX, takeoffX, kPoint, inrunHeight: collisionHeight, landingHeight: collisionHeight,
    surfaceAngle: x => observedAt(row, x, row.x, 'surface_angle'),
    inrunSlope: x => observedAt(row, x, Math.fround((row.x + takeoffX) / 2), 'early_takeoff_slope'),
    surfaceSlope: x => observedAt(row, x, row.x, 'flight_reach_slope'),
    surfaceHeight(x) {
      const behind = Math.fround(row.x - 1);
      if (x === behind) return observedAt(row, x, behind, 'flight_behind_height');
      return observedAt(row, x, row.x, row.airborne ? 'flight_surface_height' : 'height');
    },
    measureLanding(x, offset) {
      return measureRecordedLanding(distanceEvidence, takeoffX, Math.fround(x - offset));
    },
  };
}

export function recordedRolloutCourse(row, takeoffX) {
  const height = x => observedAt(row, x, row.x, 'collision_height');
  return {
    takeoffX, inrunHeight: height, landingHeight: height, surfaceHeight: height,
    surfaceAngle: x => observedAt(row, x, row.x, 'surface_angle'),
    flightSurfaceHeight(x) {
      const behind = Math.fround(row.x - 1);
      return x === behind
        ? observedAt(row, x, behind, 'flight_behind_height')
        : observedAt(row, x, row.x, 'flight_surface_height');
    },
    surfaceSlope(x) {
      return x === row.x
        ? observedAt(row, x, row.x, 'braking_slope')
        : observedAt(row, x, Math.fround(row.x + 5), 'braking_slope_ahead');
    },
  };
}
