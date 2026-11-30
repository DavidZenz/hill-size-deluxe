import { centeredNoise, GameRandom } from './game-random.mjs';

const single = Math.fround;
const difficultyNoise = [4, 3, 2, 1, single(0.2)];
export const worldCupCpuLevels = [4, 3, 2, 1, 0, 5, 5, 5];
export const teamCupCpuLevels = [2, 2, 3, 4];

// The two biases are chosen once per cup. Noise at each hill is a separate draw.
export function createCpuProfile(random, level, noiseLevel = level) {
  const scale = difficultyNoise[level];
  const bias = () => {
    const sign = 2 * random.below(2) - 1;
    return single(sign * scale * 0.3 + centeredNoise(random, 6) * (difficultyNoise[noiseLevel] / 10 + 0.3));
  };
  return { takeoffBias: bias(), flightBias: bias(), level };
}

export function cpuProfileForHill(random, profile) {
  return { ...profile, takeoffTendency: centeredNoise(random, 6), flightTendency: centeredNoise(random, 6) };
}

// DSJ 2.10 initializes these thresholds when it enters a jump (EXE 0x18860).
export function initializeCpuControls(profile, kPoint, seed) {
  const random = new GameRandom(seed);
  const noise = draws => centeredNoise(random, draws);
  const { takeoffTendency, flightTendency, takeoffBias, flightBias, level } = profile;

  let takeoffLeft = single(takeoffBias / 12 * 0.8 + 0.18 + takeoffTendency / 20 * 0.8 + noise(6) / 25);
  takeoffLeft = single(takeoffLeft + (250 - kPoint) / 10_000);
  if (takeoffLeft < 0.108) takeoffLeft = single((0.65 - random.below(15) / 100) * 0.18);
  if (takeoffLeft > 0.252) takeoffLeft = single((random.below(15) / 100 + 1.35) * 0.18);
  const takeoffRight = Math.max(takeoffLeft, single(takeoffLeft + (5 - level) / 70 * noise(4) * 0.5 - 0.01));
  const steeringDelay = single(random.below(10) / 100 + 0.05);
  const steeringWindow = single(random.below(30) / 100 + 0.5);
  const targetPose = single((flightBias / 12 * 1.3 + flightTendency / 10 + noise(6) / 15) / 1.7 - 0.38);

  let landingThreshold = single(noise(3) * 0.3 + 0.6 + (5 - level) * Math.abs(noise(3) + 0.7) * 0.15);
  let landingWidth = single(noise(3) * 0.4 + 0.35 + noise(2) * 0.1);
  landingWidth = Math.min(single(0.42), Math.max(0, landingWidth));
  const mistimedLanding = random.below(40) === 1;
  if (mistimedLanding) {
    if (random.below(2) === 1) {
      landingWidth = single(noise(3) * 0.2 + 0.7);
      landingThreshold = single(landingThreshold + 0.7);
    } else {
      landingThreshold = single(noise(2) * 0.3);
    }
  }

  return {
    controller: {
      takeoffLeft, takeoffRight, steeringDelay, steeringWindow, steeringRemaining: steeringWindow,
      targetPose, landingThreshold, landingWidth, canAdjustLanding: true, mistimedLanding,
    },
    seed: random.seed,
  };
}

// The DOS sampler runs after motion advances and before the jump phase changes.
export function sampleCpuControls(previous, { tick, phase, motion, pose, landingOffset, course, wind }) {
  const controller = { ...previous };
  const { x, height, speed, velocityX, velocityDown, surfaceAngle, timeStep } = motion;
  const random = new GameRandom(wind.seed);
  let left = tick === 70;
  let right = false;
  let motionY = 0;

  if (phase === 3 || phase === 4) {
    const toLip = single((course.takeoffX - x) / Math.cos(surfaceAngle) / speed);
    left ||= !(toLip >= controller.takeoffLeft);
    right = !(toLip >= controller.takeoffRight);
  }

  if (phase === 6 || phase === 7) {
    if (controller.steeringDelay > 0) controller.steeringDelay = single(controller.steeringDelay - timeStep);
    else {
      controller.steeringDelay = 0;
      controller.steeringRemaining = single(controller.steeringRemaining - timeStep);
      const blend = (controller.steeringWindow - controller.steeringRemaining) / controller.steeringWindow;
      if (blend > Math.abs(pose / controller.targetPose) || controller.steeringRemaining < 0) {
        if (pose - 0.05 - random.below(30) / 100 > controller.targetPose) motionY = 1;
        if (pose + 0.05 + random.below(30) / 100 < controller.targetPose) motionY = -1;
      }
    }
  }

  if (phase >= 6 && phase <= 8) {
    const gap = height - course.landingHeight(x);
    if (velocityDown > 0) {
      const descent = velocityDown / velocityX;
      const closingTime = single(single(gap / (descent + course.landingSlope(x)) * descent) / velocityDown);
      const toLanding = closingTime >= 0 ? closingTime : 10;
      right = toLanding < controller.landingThreshold;
      if (right && controller.canAdjustLanding && !controller.mistimedLanding) {
        const angle = single(velocityX === 0 ? Math.PI - surfaceAngle
          : Math.abs(Math.atan(-descent) - course.surfaceAngle(single(x + 5))));
        const airspeed = single(Math.sqrt(velocityDown ** 2 + velocityX ** 2));
        const impact = single(Math.sqrt(Math.abs(Math.sin(angle) * airspeed)));
        if (impact > 2) controller.landingWidth = single(controller.landingWidth - (impact - 2) * 1.75);
        controller.canAdjustLanding = false;
      }
      if (controller.landingWidth < landingOffset) left = true;
    }
    const mistimed = Number(controller.mistimedLanding);
    if (gap < 1.3 - mistimed) right = true;
    if (gap > 3 + mistimed) left = right = false;
  }

  return { controller, left, right, motionY, sampledSeed: random.seed };
}
