import { centeredNoise, GameRandom } from './game-random.mjs';

const single = Math.fround;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const smallHillScoring = [60, 2];
const largeHillScoring = [60, 1.7999999999999998];
const flyingHillScoring = [120, 1.2];

function distanceScoring(kPoint) {
  if (kPoint <= 90) return smallHillScoring;
  return kPoint < 145 ? largeHillScoring : flyingHillScoring;
}

// The gate-timeout and normal result branches use the same K-point bands.
// EXE 0x19a85–0x19b07 and 0x1aba2–0x1ac33.
export function distancePoints(kPoint, scoringDistance, previousTotal = 0) {
  const [base, pointsPerMeter] = distanceScoring(kPoint);
  return single(previousTotal + base + (scoringDistance - kPoint) * pointsPerMeter);
}

// The cup gate estimates the distance using 57 style points (EXE 0x3d98).
export function estimateJumpDistance(kPoint, points) {
  const [base, pointsPerMeter] = distanceScoring(kPoint);
  const pointsAfterStyle = single(points - 57);
  return Math.max(0, single(kPoint + (pointsAfterStyle - base) / pointsPerMeter));
}

export function jumpPoints(kPoint, scoringDistance, countedMarks, previousTotal = 0) {
  let total = distancePoints(kPoint, scoringDistance, previousTotal);
  if (!countedMarks.length) return total;
  for (const mark of countedMarks) total = single(total + mark);
  // DOS truncates to an integer before converting back, so zero has no sign.
  return single(Math.trunc(total * 10) / 10 + 0);
}

// The airborne update reads the pose and wobble before the current input.
// EXE 0x19fdd–0x1a154.
export function advanceFlightStyle(style, previous, motion) {
  if (!motion.airborne) return style;
  const dt = motion.timeStep;
  const [a, b, c, d] = previous.wobble;
  const postureCost = (previous.pose + 0.35) ** 2 * dt * 1.5;
  const firstWobbleCost = (a * a + b * b) * 0.3 * dt;
  const secondWobbleCost = (c * c + d * d) * 0.3 * dt;
  const preparing = previous.phase >= 8;
  const { prepSeconds } = style;
  let cost = style.cost + postureCost + firstWobbleCost + secondWobbleCost;
  if (preparing) {
    const weight = prepSeconds > 0.1 ? 3 * prepSeconds - 0.1 : 0;
    cost = style.cost + weight * (postureCost + firstWobbleCost + secondWobbleCost);
  }
  return {
    cost: single(cost),
    airSeconds: single(style.airSeconds + dt),
    prepSeconds: preparing && prepSeconds < 0.4 ? single(prepSeconds + dt) : prepSeconds,
  };
}

export function roundJudgeMark(value) {
  const scaled = (0.24999 + value) * 2;
  const floor = Math.floor(scaled);
  const rounded = scaled - floor === 0.5 && floor % 2 === 0 ? floor : Math.round(scaled);
  return rounded / 2;
}

// Evaluate the result for a computed contact. The contact
// state's seed precedes the impact and judging draws (EXE 0x1acee–0x1b1a2).
export function evaluateJumpJudging(contact, flight, course = contact.course) {
  const { animation, motion, result, tick } = contact;
  const { kPoint, takeoffX } = course;
  if (!motion.touchedGround || !animation.impact || !result) {
    throw new RangeError('Expected first contact');
  }
  const random = new GameRandom(contact.wind.seed);
  // One severity draw, four ski-yaw draws and two auxiliary joint draws.
  for (let draw = 0; draw < 7; draw++) random.below(1);
  if (motion.x <= takeoffX) {
    // The result latch bypasses the judging and reveal draws at EXE 0x1ac35.
    return {
      flightDeduction: flight.cost, marks: Array(5).fill(20), counted: Array(5).fill(0),
      lowJudge: 0, highJudge: 0, revealTicks: Array(5).fill(0), capDraws: 0,
      total: distancePoints(kPoint, 0), postResultSeed: random.seed,
    };
  }
  const flightDeduction = single(clamp(single(3.5 * flight.cost / (flight.airSeconds + 0.1) - 0.4), 0, 0.35));
  const fell = Number(animation.impact.fallType > 0);
  const landingCost = (0.4 - contact.landingOffset) ** 2 * 18;
  const takeoffCost = (0.2 - contact.takeoffTime) * 12.5;
  const firstYawCost = Math.sqrt(Math.abs(animation.firstYawTarget));
  const secondYawCost = Math.sqrt(Math.abs(animation.secondYawTarget));
  let capDraws = 0;
  const marks = Array.from({ length: 5 }, () => {
    let mark = 20;
    mark -= firstYawCost * (40 + random.below(75)) / 100;
    mark -= secondYawCost * (40 + random.below(75)) / 100;
    mark -= fell * (70 + random.below(35)) / 10;
    mark -= landingCost * (70 + random.below(45)) / 100;
    mark -= takeoffCost * (60 + random.below(55)) / 100;
    mark -= flightDeduction * 10 * (60 + random.below(55)) / 100;
    mark = single(mark + centeredNoise(random, 6) + 0.4 * centeredNoise(random, 2) - 0.3);
    mark = clamp(mark, 0, 20);
    if (fell && mark > 10) {
      capDraws++;
      mark = single(10 - random.below(15) / 10);
    }
    return roundJudgeMark(mark);
  });
  let lowJudge = marks.indexOf(Math.min(...marks)) + 1;
  let highJudge = marks.indexOf(Math.max(...marks)) + 1;
  if (lowJudge === highJudge) {
    lowJudge = 4;
    highJudge = 5;
  }
  const counted = marks.map((_, i) => Number(i + 1 !== lowJudge && i + 1 !== highJudge));
  const revealTicks = marks.map(() => tick + 60 + random.below(120));
  const total = jumpPoints(kPoint, result.scoringDistance, marks.filter((_, i) => counted[i]));
  return {
    flightDeduction, marks, counted, lowJudge, highJudge, revealTicks, capDraws,
    total, postResultSeed: random.seed,
  };
}
