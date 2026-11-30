import { createJumpAnimation, advanceJumpAnimation } from './jump-animation.mjs';
import { createSkiMotion, stepSkiMotion } from './ski-motion.mjs';
import { sampleDosVerticalMotion, stepFlightControls } from './flight-controls.mjs';
import { distancePoints } from './jump-judging.mjs';
import { stepWind } from './wind.mjs';

const single = Math.fround;

function disqualifiedResult(kPoint) {
  return { disqualified: true, distance: 0, scoringDistance: 0, total: distancePoints(kPoint, 0) };
}

// The DOS replay supplies the initial weather and random seed. The jumper,
// timing, animation and hill are initialized by the game.
// EXE 0x209d4 clears the first two wobble fields and retains the ski pair.
export function createSkiJump(wind, course, skiWobble = [0, 0]) {
  const motion = createSkiMotion(course);
  return {
    // EXE 0x20935 initializes the counter to 1 before the first update.
    tick: 1, phase: 1, finished: false, gateSeconds: 16, startSteps: 0,
    wind: { ...wind }, course, motion, animation: createJumpAnimation(motion.surfaceAngle),
    pose: 0, wobble: [0, 0, ...skiWobble], lastImpulse: 0, takeoffTime: 0,
    landingSide: 0, landingOffset: 0, result: null,
  };
}

// The physical step precedes the button check. Velocity consumes the accumulated
// impulse on the tick the jumper leaves the inrun, before that tick's new inputs.
function applyTakeoff(jump, buttonCount, { takeoffX, inrunSlope }) {
  const motion = jump.motion;
  const extension = jump.animation.animationParameter;
  if (motion.x < takeoffX) {
    const weight = Math.cos((extension / 1.08 - 0.5) / 0.5 * Math.PI / 2);
    jump.lastImpulse = single(buttonCount * 1275 * motion.timeStep * weight);
    jump.takeoffTime = single(jump.takeoffTime + buttonCount * motion.timeStep / 2);
    motion.impulseX = single(motion.impulseX - Math.sin(motion.surfaceAngle) * jump.lastImpulse);
    motion.impulseUp = single(motion.impulseUp + Math.cos(motion.surfaceAngle) * jump.lastImpulse);
  }
  if (extension > 1.07) {
    if (motion.x <= takeoffX) {
      motion.releasePending = true;
      const slope = inrunSlope(single((motion.x + takeoffX) / 2));
      jump.takeoffTime = single(jump.takeoffTime
        - (takeoffX - motion.x) * Math.sqrt(1 + slope * slope) / motion.speed);
    }
    jump.phase = 5;
  }
}

// One 70 Hz sample through first contact. left/right are button states and
// motionY is a signed vertical mouse count. Neither replay metadata nor expected
// positions are consulted by this function.
export function stepSkiJump(previous, input = {}, recordReplay, course = previous.course) {
  if (previous.finished) return previous;
  const tick = previous.tick + 1;
  const wind = stepWind(previous.wind, tick);
  const animation = previous.animation;
  const motion = stepSkiMotion({
    ...previous.motion, pose: previous.pose, bodyScale: animation.bodyScale,
    firstSurfaceAngle: animation.firstSurfaceAngle, secondSurfaceAngle: animation.secondSurfaceAngle,
    groundAnimation: animation.template, windSpeed: wind.speed, windAngle: wind.angle,
  }, course);
  const jump = { ...previous, tick, wind, motion };
  const dt = motion.timeStep;
  const { left = false, right = false, motionY = 0 } = typeof input === 'function' ? input(jump) : input;
  const buttons = Number(Boolean(left)) + Number(Boolean(right));

  // The original tests the phases in sequence. A jump can pass through several
  // phases during a single tick at release and again at landing.
  if (jump.phase === 1) {
    if (tick % 70 === 35 && jump.gateSeconds > 0) jump.gateSeconds--;
    if (jump.gateSeconds === 0) {
      jump.gateSeconds = -1;
      jump.finished = true;
      jump.result = disqualifiedResult(course.kPoint);
    } else if (tick >= 65 && left && jump.gateSeconds > 0) {
      jump.phase = 2;
      motion.speed = motion.initialSpeed = 1;
      recordReplay?.('start', tick);
    }
  }
  if (jump.phase === 2) {
    jump.startSteps++;
    if (jump.startSteps > 20 && buttons === 0) jump.phase = 3;
  }
  const enteredTakeoff = jump.phase === 3 && buttons > 0;
  if (enteredTakeoff) {
    jump.phase = 4;
    recordReplay?.('takeoff', tick);
  }
  if (jump.phase === 4) {
    if (motion.x < course.takeoffX) recordReplay?.('takeoffButtons', tick, buttons);
    applyTakeoff(jump, buttons, course);
  }
  if (jump.phase === 5 && motion.airborne) jump.phase = 6;
  if (jump.phase === 6 && buttons === 0) jump.phase = 7;

  let flightPose;
  if (jump.phase === 6 || jump.phase === 7) {
    const sampledY = sampleDosVerticalMotion(motionY);
    recordReplay?.('motion', tick, sampledY);
    const controls = stepFlightControls({
      pose: previous.pose, wobble: previous.wobble, seed: wind.seed,
      motionY: sampledY,
      timeStep: dt, windSpeed: wind.speed, windAngle: wind.angle,
    });
    jump.pose = flightPose = controls.pose;
    jump.wobble = controls.wobble;
    jump.wind = { ...wind, seed: controls.seed };
  }
  if (jump.phase === 7 && buttons > 0) {
    jump.phase = 8;
    jump.pose = 0.75;
    jump.landingSide = left ? 2 : 1;
    if (left) recordReplay?.('landingLeft', tick);
    if (right) recordReplay?.('landingRight', tick);
  }
  if (jump.phase === 8 || motion.touchedGround) {
    jump.landingOffset = single(Math.min(0.6, single(jump.landingOffset + dt)));
    if (jump.landingOffset >= 0.6 || (jump.landingSide === 1 && left)
      || (jump.landingSide === 2 && right) || !motion.airborne) jump.phase = 9;
    if ((jump.landingSide || 1) === 1 && left) recordReplay?.('landingLeft', tick);
    if (jump.landingSide === 2 && right) recordReplay?.('landingRight', tick);
  }
  if (motion.touchedGround) {
    jump.phase = 11;
    jump.pose = 1; // Contact result block, EXE 0x1b1be.
    jump.finished = true;
    if (motion.x <= course.takeoffX) {
      jump.gateSeconds = -1; // EXE 0x1ab49 latches a zero-distance result.
      jump.result = disqualifiedResult(course.kPoint);
    } else {
      jump.takeoffTime = Math.max(0, jump.takeoffTime); // EXE 0x1ac6a.
      jump.result = course.measureLanding(motion.x, jump.landingOffset);
    }
  }
  jump.animation = advanceJumpAnimation(animation, {
    phase: jump.phase, airborne: motion.airborne,
    x: motion.x, height: motion.height, surfaceAngle: motion.surfaceAngle,
    pose: jump.pose, flightPose, enteredTakeoff, wobble: jump.wobble,
    timeStep: dt, landingOffset: jump.landingOffset,
    randomSeed: jump.wind.seed, landingSide: jump.landingSide,
    impactSpeed: motion.impactSpeed, impactAngle: motion.impactAngle, course,
  });
  return jump;
}
