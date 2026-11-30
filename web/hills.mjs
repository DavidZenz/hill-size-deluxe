import { createHillGeometry } from '../analysis/hill-geometry.mjs';

// Each entry supplies independent construction parameters. The mesh and the
// simulation use the same curves so the skier lands on the rendered surface.
const roster = [
  ['Birch Hollow', 50, 0.70, 6], ['Juniper Run', 55, 0.73, 7],
  ['Frost Creek', 60, 0.71, 8], ['Snowmelt Ridge', 65, 0.74, 9],
  ['Silver Basin', 70, 0.75, 10], ['Larch Pass', 75, 0.72, 9],
  ['Copper Vale', 80, 0.77, 10], ['Pine Shelf', 85, 0.78, 12],
  ['Alder Peak', 90, 0.79, 10], ['Slate Ridge', 95, 0.81, 13],
  ['Flint Summit', 100, 0.82, 12], ['Raven Ridge', 105, 0.83, 14],
  ['Hawkstone', 110, 0.80, 11], ['Bluewater', 115, 0.84, 15],
  ['Hemlock Ridge', 120, 0.86, 13], ['Windward', 125, 0.87, 16],
  ['Sage Mountain', 135, 0.89, 17], ['Far Peak', 140, 0.87, 18],
  ['Granite Pass', 145, 0.90, 16], ['Moonstone', 150, 0.91, 19],
  ['Cloud Basin', 155, 0.92, 20], ['Stonehaven', 160, 0.94, 18],
  ['Iron Ledge', 170, 0.95, 23], ['Silver Crown', 175, 0.97, 24],
  ['Avalanche Pass', 180, 0.96, 22], ['Cedar Summit', 190, 0.99, 25],
  ['Storm Canyon', 200, 1.00, 26], ['Whitehorn', 205, 1.03, 27],
  ['Wolf Glacier', 215, 1.02, 29], ['Meridian Crest', 225, 1.04, 30],
  ['Winter Crown', 240, 1.06, 31], ['The High Divide', 250, 1.08, 33],
];

const limit = (value, min, max) => Math.min(max, Math.max(min, value));
const smooth = t => t * t * (3 - 2 * t);
const integral = t => t ** 3 * (1 - t / 2);

function transition(x, length, from, to) {
  const t = limit(x / length, 0, 1);
  return {
    slope: from + (to - from) * smooth(t),
    height: from * x + (to - from) * length * integral(t),
  };
}

function pointAtDistance(geometry, finishX, distance) {
  let min = geometry.takeoffX;
  let max = finishX;
  for (let pass = 0; pass < 19; pass++) {
    const middle = (min + max) / 2;
    if (geometry.measureLanding(middle, 0).distance < distance) min = middle;
    else max = middle;
  }
  return (min + max) / 2;
}

function createHill([name, kPoint, steepness, bank], index) {
  const takeoffX = Math.fround(24 + kPoint * 0.395 + bank * 0.48);
  const lipHeight = 6 + bank * 0.13;
  const startX = 3;
  const approachLength = 0.34 * takeoffX;
  const straightEnd = takeoffX - approachLength;
  const startSlope = -(0.60 + kPoint * 0.00125) * steepness;
  const endSlope = -0.13 - kPoint * 0.00036;
  const approachStart = lipHeight - (startSlope + endSlope) * approachLength / 2;
  function inrun(x) {
    const delta = x - straightEnd;
    if (delta <= 0) return { height: approachStart + startSlope * delta, slope: startSlope };
    if (x >= takeoffX) return { height: lipHeight + endSlope * (x - takeoffX), slope: endSlope };
    const curve = transition(delta, approachLength, startSlope, endSlope);
    return { ...curve, height: approachStart + curve.height };
  }

  const landingStart = lipHeight - 2.8 - 0.017 * kPoint;
  const knollLength = 0.36 * kPoint;
  const knollSlope = -0.26 - 0.0011 * bank;
  const landingSteepness = -0.53 - 0.00072 * kPoint - 0.0021 * bank;
  const landingEnd = kPoint * 0.82;
  const rolloutLength = 0.48 * kPoint + 19;
  const openSlope = 0.078;
  const afterKnoll = landingStart + (knollSlope + landingSteepness) * knollLength / 2;
  const startRollout = afterKnoll + (landingEnd - knollLength) * landingSteepness;
  const endRollout = startRollout + (landingSteepness + openSlope) * rolloutLength / 2;
  function landing(x) {
    const delta = x - takeoffX;
    if (delta <= 0) return { height: landingStart + knollSlope * delta, slope: knollSlope };
    if (delta < knollLength) {
      const curve = transition(delta, knollLength, knollSlope, landingSteepness);
      return { ...curve, height: landingStart + curve.height };
    }
    if (delta <= landingEnd) {
      return { height: afterKnoll + (delta - knollLength) * landingSteepness, slope: landingSteepness };
    }
    if (delta < landingEnd + rolloutLength) {
      const curve = transition(delta - landingEnd, rolloutLength, landingSteepness, openSlope);
      return { ...curve, height: startRollout + curve.height };
    }
    return { height: endRollout + (delta - landingEnd - rolloutLength) * openSlope, slope: openSlope };
  }

  const geometry = createHillGeometry({
    startX, takeoffX, kPoint,
    inrunHeight: x => inrun(x).height,
    inrunSlope: x => inrun(x).slope,
    landingHeight: x => landing(x).height,
    landingSlope: x => landing(x).slope,
  });
  const finishX = takeoffX + landingEnd + rolloutLength + 65;
  return Object.freeze({
    id: name.toLowerCase().replace(/^the /, '').replaceAll(' ', '-'), name, kPoint,
    className: kPoint < 90 ? 'Training hill' : kPoint < 125 ? 'Normal hill' : kPoint < 180 ? 'Large hill' : 'Flying hill',
    geometry, finishX, kPointX: pointAtDistance(geometry, finishX, kPoint),
    width: 12 + kPoint * 0.045, environmentSeed: index * 83 + 593,
  });
}

export const hills = Object.freeze(roster.map(createHill));
export const defaultHill = hills.find(hill => hill.kPoint === 105);
