import { landingArcLength, reportedLandingDistance } from './hill-geometry.mjs';

export function integrateMeasuredSlopes(start, end, slopes, observe) {
  let index = 0;
  const total = landingArcLength(start, end, (midpoint, origin) => {
    const slope = slopes[index++];
    if (!Number.isFinite(slope)) throw new Error(`Missing measured slope at X=${midpoint}`);
    observe?.(midpoint, origin, slope);
    return slope;
  });
  if (index !== slopes.length) throw new Error('Unused measured landing slopes');
  return total;
}

// Fresh probes can feed every slope to the replay. Archived cases retain the
// final interval and its prefix for offline verification.
export function measureRecordedLanding(evidence, start, end) {
  if (!evidence || start !== evidence.start || end !== evidence.end) {
    throw new Error(`Missing landing-distance evidence for X=${start} to X=${end}`);
  }
  const { slopes, last, nativePrefix, nativeTotal } = evidence;
  if (slopes) {
    const total = integrateMeasuredSlopes(start, end, slopes);
    if (total !== nativeTotal) throw new Error('The complete landing arc differs from DOS');
    return reportedLandingDistance(total);
  }
  let samples = 0;
  const total = landingArcLength(last.origin, end, midpoint => {
    if (midpoint !== last.midpoint || samples !== 0) throw new Error(`Unexpected final midpoint at X=${midpoint}`);
    samples++;
    return last.slope;
  }, nativePrefix);
  if (samples !== 1 || total !== nativeTotal) throw new Error('The final landing segment differs from DOS');
  return reportedLandingDistance(total);
}
