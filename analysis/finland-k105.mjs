import { createHillGeometry } from './hill-geometry.mjs';

// Recovered DSJ 2.10 Finland course. Coordinates are the game's simulation units.
// Global coefficient slots, function inputs and stored results are binary32.
const single = Math.fround;

const flatEnd = 9;
const lineEnd = 23;
export const takeoffX = single(52.3);
const lineSlope = single(-1.1);
const lineIntercept = 221;
const lipA = single(0.017);
const lipB = single(lineSlope - 2 * lipA * lineEnd);
const lipC = single(lineSlope * lineEnd + lineIntercept
  - lipA * lineEnd * lineEnd - lipB * lineEnd);

const landingCenter = 132;
const landingMidHeight = 132;
const landingAmplitude = 48;
const inverseWidth = single(1 / 52);
const outRunStart = 220;
const outRunA = single(0.003);
const terrainCorrection = single(0.6);

function approachHeight(x) {
  if (x <= lineEnd) return lineSlope * Math.max(flatEnd, x) + lineIntercept;
  return lipA * x * x + lipB * x + lipC;
}

function approachSlope(x) {
  if (x < flatEnd) return 0;
  if (x <= lineEnd) return lineSlope;
  return 2 * lipA * x + lipB;
}

function hillHeight(x) {
  const t = (x - landingCenter) * inverseWidth;
  const positive = Math.exp(t);
  const negative = Math.exp(-t);
  return (negative - positive) * landingAmplitude / (positive + negative) + landingMidHeight;
}

function hillSlope(x) {
  const t = (x - landingCenter) * inverseWidth;
  const sum = Math.exp(t) + Math.exp(-t);
  return -4 * landingAmplitude * inverseWidth / (sum * sum);
}

// The initializer uses the already stored single-precision hill height and slope.
const outRunB = single(single(hillSlope(outRunStart)) - 2 * outRunA * outRunStart);
const outRunC = single(single(hillHeight(outRunStart))
  - outRunA * outRunStart * outRunStart - outRunB * outRunStart);

// Bare ground, including the terrain underneath the inrun (EXE 0x238CE).
function bareGroundHeight(x) {
  if (x > outRunStart) return single(outRunA * x * x + outRunB * x + outRunC);
  let height = single(hillHeight(x));
  if (x <= takeoffX) {
    height = single(height - approachHeight(takeoffX) * terrainCorrection);
    // The ground correction extends the straight line below x=9.
    const correction = x > lineEnd ? approachHeight(x) : lineSlope * x + lineIntercept;
    height = single(height + correction * terrainCorrection);
  }
  return height;
}

function landingSlope(x) {
  if (x > outRunStart) return single(2 * outRunA * x + outRunB);
  let slope = single(hillSlope(x));
  if (x <= takeoffX) {
    slope = single(slope - approachSlope(takeoffX) * terrainCorrection);
    const correction = x > lineEnd ? approachSlope(x) : lineSlope;
    slope = single(slope + correction * terrainCorrection);
  }
  return slope;
}

export const finlandK105 = createHillGeometry({
  startX: 10, takeoffX, kPoint: 105,
  inrunHeight: approachHeight, inrunSlope: approachSlope,
  landingHeight: bareGroundHeight, landingSlope,
});

export const { inrunHeight, inrunSlope, landingHeight, surfaceHeight, surfaceSlope, surfaceAngle, measureLanding }
  = finlandK105;
