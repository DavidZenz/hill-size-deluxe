const single = Math.fround;

// Midpoint integration with the reference's binary32 stores and shortened
// final interval. The slope callback receives the rounded midpoint and origin.
export function landingArcLength(start, end, slopeAt, total = 0) {
  let current = start;
  let step = single(0.1);
  while (current !== end) {
    if (current + step > end) step = single(end - current);
    const slope = slopeAt(single(current + step / 2), current);
    total = single(total + step * Math.sqrt(1 + slope * slope));
    const next = single(current + step);
    if (next === current) throw new RangeError('Coordinate exceeds the resolution of the course integrator');
    current = next;
  }
  return total;
}

export function reportedLandingDistance(total) {
  // EXE 0x1aadb–0x1ab22 converts each scaled distance through a signed
  // integer. Converting that integer back makes a truncated zero positive.
  const distance = single(Math.trunc(total * 100) / 100 + 0);
  return { distance, scoringDistance: single(Math.trunc(distance * 2) / 2 + 0) };
}

// A profile supplies the inrun and landing curves and their local slopes.
// All geometry queries consume and return binary32 values.
export function createHillGeometry({
  startX, takeoffX, kPoint, inrunHeight, inrunSlope, landingHeight, landingSlope,
}) {
  startX = single(startX);
  takeoffX = single(takeoffX);
  kPoint = single(kPoint);
  if (![startX, takeoffX, kPoint].every(Number.isFinite) || startX >= takeoffX || kPoint <= 0) {
    throw new RangeError('Expected finite hill coordinates and a positive K-point');
  }
  if (![inrunHeight, inrunSlope, landingHeight, landingSlope].every(curve => typeof curve === 'function')) {
    throw new TypeError('Expected height and slope functions for the inrun and landing');
  }
  const rounded = curve => x => single(curve(single(x)));
  const rampHeight = rounded(inrunHeight);
  const rampSlope = rounded(inrunSlope);
  const groundHeight = rounded(landingHeight);
  const groundSlope = rounded(landingSlope);

  function surfaceHeight(inputX) {
    const x = single(inputX);
    return x < takeoffX ? rampHeight(x) : groundHeight(x);
  }

  function surfaceSlope(inputX) {
    const x = single(inputX);
    return x <= takeoffX ? rampSlope(x) : groundSlope(x);
  }

  function surfaceAngle(x) {
    return single(Math.atan(surfaceSlope(x)));
  }

  // The reference measurement integrates the landing slope at 0.1-unit
  // midpoints up to the player's X minus the landing offset.
  function measureLanding(playerX, offset) {
    const x = single(playerX);
    const end = single(x - single(offset));
    if (!Number.isFinite(x) || !Number.isFinite(end)) throw new RangeError('Expected finite course coordinates');
    if (x <= takeoffX) return { distance: 0, scoringDistance: 0 };
    return reportedLandingDistance(landingArcLength(takeoffX, end, groundSlope));
  }

  return Object.freeze({
    startX, takeoffX, kPoint,
    inrunHeight: rampHeight, inrunSlope: rampSlope, landingHeight: groundHeight, landingSlope: groundSlope,
    surfaceHeight, surfaceSlope, surfaceAngle, measureLanding,
  });
}
