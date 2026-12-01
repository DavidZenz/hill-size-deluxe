import { advanceFlightStyle } from './jump-judging.mjs';
import { GameRandom } from './game-random.mjs';
import { stepSkiMotion } from './ski-motion.mjs';
import { airbornePitchTargets, approach, groundedLandingTargets, groundedPitchTarget } from './jump-animation.mjs';
import { stepWind } from './wind.mjs';
import { advanceBodyJoints, selectBodyTemplate, setBodyJoint, setLandingBodyTargets } from './body-joints.mjs';

const single = Math.fround;
const standing = {
  yaw: 0, yawRate: single(1.2), extension: single(1.08 * single(0.98)), stanceRate: single(0.4), torso: single(1.26),
};
const braking = {
  yaw: single(-0.3), yawRate: 0.5, extension: single(1.08 * single(0.95)), stanceRate: single(0.6), torso: single(0.9),
};
const pi = 3.1415926536;
const quarterPi = 0.7853981634;
// FLD of the 80-bit literal at EXE 0x217ff yields 0x3fb9999999999999
// in the DOSBox reference. It scales the tumble yaw and stance updates.
const tumbleScale = 0.09999999999999999;
// The extended literal loaded at EXE 0x1b584 becomes 0x3ffccccccccccccc in DOSBox.
const firstReboundYawScale = 1.7999999999999998;
const immediateTumble = { targetBase: 0.6, targetBound: 110, rateBase: 0.5, rateBound: 160 };
const delayedTumble = { targetBase: 0, targetBound: 90, rateBase: 0.5, rateBound: 160 };
const dropTumble = { targetBase: 3.4, targetBound: 250, rateBase: 0.5, rateBound: 220 };

// Result processing consumes RNG and may overwrite the style cost at contact.
// Supply the result seed and, when available, the three stored style counters.
export function startSkiRollout(contact, postResultSeed, flightStyle, course = contact.course) {
  if (contact.phase !== 11 || !contact.motion.touchedGround || !contact.animation.impact) {
    throw new RangeError('Expected a Finland jump at first contact');
  }
  if (!Number.isInteger(postResultSeed) || postResultSeed < 0 || postResultSeed > 0xffffffff) {
    throw new RangeError('Expected the post-result RNG seed as a uint32');
  }
  const { tick, phase, pose, motion, wind, animation, result, landingSide, landingOffset } = contact;
  const { posture, ...rolloutAnimation } = animation;
  const { firstBend, secondBend, firstBendTarget, secondBendTarget, bendRate } = posture;
  rolloutAnimation.bends = {
    firstBend, secondBend, firstBendTarget, secondBendTarget,
    firstBendRate: bendRate, secondBendRate: bendRate,
  };
  rolloutAnimation.torso = { pitch: posture.torso, target: posture.torsoTarget, rate: posture.torsoRate };
  rolloutAnimation.lean = { value: posture.lean ?? 0, target: posture.leanTarget ?? 0, rate: posture.leanRate ?? 0 };
  rolloutAnimation.bodyJoints ??= selectBodyTemplate({}, 1);
  return {
    tick, phase, pose, motion, wind: { ...wind, seed: postResultSeed }, course,
    animation: rolloutAnimation, landingSide, landingOffset, delayedReboundCount: 0,
    result, status: rolloutStatus(motion), ...(flightStyle && { flightStyle, wobble: contact.wobble }),
  };
}

// Replay Studio ends a grounded jump at speed <= 0.01 (EXE 0x1c993).
function rolloutStatus(motion) {
  return !motion.airborne && motion.speed <= 0.01 ? 'stopped' : 'rolling';
}

// EXE 0x21847. Preserve the native target and rate draw order.
function setTumbleTargets(animation, random, { targetBase, targetBound, rateBase, rateBound }) {
  const offset = () => single(targetBase) + random.below(targetBound) / 100;
  const rate = () => single(single(rateBase) + random.below(rateBound) / 100);
  const blendYaw = (target, current) => single(
    (target + current) * 0.5 - offset() * (2 * random.below(2) - 1) * tumbleScale,
  );
  animation.firstYawTarget = blendYaw(animation.firstYawTarget, animation.yaw);
  animation.secondYawTarget = blendYaw(animation.secondYawTarget, animation.secondYaw);
  animation.firstYawRate = rate();
  animation.secondYawRate = rate();

  // The randomized pitch targets are replaced below by targets derived from
  // knee bend. Keep the two target and two rate draws in their original order.
  offset();
  offset();
  rate();
  rate();
  const bends = { ...animation.bends };
  bends.firstBendTarget = single((bends.firstBendTarget + bends.firstBend) * 0.5 - offset());
  bends.secondBendTarget = single((bends.secondBendTarget + bends.secondBend) * 0.5 - offset());
  rate();
  rate();
  animation.bends = bends;
  animation.firstPitchTarget = single(bends.firstBendTarget - 1.5);
  animation.secondPitchTarget = single(bends.secondBendTarget - 1.5);
  animation.firstPitchRate = animation.secondPitchRate = single(0.4);

  const joints = animation.bodyJoints;
  offset(); // The torso target is replaced by the mean of the knee targets.
  offset(); // Unused second torso channel.
  const torsoRate = rate();
  rate();
  bends.firstBendRate = bends.secondBendRate = torsoRate;
  offset(); // The head target is replaced by the same mean.
  offset(); // Unused second head channel.
  rate();
  rate();
  const armPitchTarget = joint => (joint.target + joint.value) * 0.5 - offset();
  const firstArmTarget = armPitchTarget(joints.arm1Pitch);
  const secondArmTarget = armPitchTarget(joints.arm2Pitch);
  setBodyJoint(joints, 'arm1Pitch', firstArmTarget, rate());
  setBodyJoint(joints, 'arm2Pitch', secondArmTarget, rate());
  // EXE 0x21af2 sets the torso target to the mean of the two knee targets.
  animation.torso = {
    ...animation.torso,
    target: single((bends.firstBendTarget + bends.secondBendTarget) * 0.5),
    rate: bends.firstBendRate,
  };
  setBodyJoint(joints, 'headPitch', animation.torso.target, torsoRate);
  for (const name of ['leg1Side', 'leg2Side']) setBodyJoint(joints, name, (8 + random.below(4)) / 10);
  for (const name of ['arm1Side', 'arm2Side']) setBodyJoint(joints, name, (9 + random.below(4)) / 10);
  animation.stanceTarget = single((0.6 + random.below(40) / 100) * 1.08);
  animation.secondStanceTarget = single((0.6 + random.below(40) / 100) * 1.08);
  const firstArmLength = (0.7 + random.below(30) / 100) * 0.74;
  const secondArmLength = (0.7 + random.below(30) / 100) * 0.74;
  animation.stanceRate = single(offset() * tumbleScale);
  animation.secondStanceRate = single(offset() * tumbleScale);
  setBodyJoint(joints, 'arm1Length', firstArmLength, offset() * tumbleScale);
  setBodyJoint(joints, 'arm2Length', secondArmLength, offset() * tumbleScale);
}

function setFirstReboundTargets(animation, random) {
  const yawTarget = target => single(target * (firstReboundYawScale + random.below(60) / 100));
  animation.firstYawTarget = yawTarget(animation.firstYawTarget);
  animation.secondYawTarget = yawTarget(animation.secondYawTarget);
  setBodyJoint(animation.bodyJoints, 'leg1Side', animation.firstYawTarget + 0.2, 3);
  setBodyJoint(animation.bodyJoints, 'leg2Side', animation.secondYawTarget + 0.2, 3);
  setTumbleTargets(animation, random, { targetBase: 3.4, targetBound: 250, rateBase: 0.3, rateBound: 220 });
  animation.phase = 12;
  animation.template = 100;
  animation.bodyScale = single(0.6);
  animation.elapsed = 0;
}

function roundToEven(value) {
  const floor = Math.floor(value);
  return value - floor === 0.5 && floor % 2 === 0 ? floor : Math.round(value);
}

function applyRecontactTumble(motion, animation, landingSide, random) {
  // Normal Replay Studio playback draws for the impact sound first.
  random.below(3000);
  const { speed, velocityX, velocityDown, mass, impactAngle } = motion;
  animation.elapsed = speed < 5 ? -100 : single(-8 / (speed - 4.2) + random.below(10) / 30);
  animation.firstYawTarget = animation.yaw;
  animation.secondYawTarget = animation.secondYaw;
  setTumbleTargets(animation, random, {
    targetBase: single(0.01 * speed),
    targetBound: roundToEven(single(0.2 * speed) * 100),
    rateBase: single(2 * speed / 100),
    rateBound: roundToEven(single(3 * speed / 100) * 100),
  });

  const secondLeads = landingSide === 2;
  const { bends, torso } = animation;
  bends.firstBendRate = secondLeads ? 2.5 : 4;
  bends.secondBendRate = secondLeads ? 4 : 2.5;
  torso.rate = 2;
  // EXE 0x1bea9–0x1bf1d snaps the target to a half-turn before testing
  // the difference from the current torso pitch.
  const pitchOffset = (0.5 * velocityX + random.below(7)) / 10;
  torso.target = single(roundToEven((torso.pitch - pitchOffset) / pi) * pi);
  if (Math.abs(torso.target - torso.pitch) > quarterPi) {
    const downwardMomentum = velocityDown * mass;
    const weightedMomentum = single(downwardMomentum * (Math.cos(impactAngle) + 0.5));
    motion.impulseUp = single(Math.min(230, weightedMomentum, 0.5 * downwardMomentum));
    motion.impulseX = single(-motion.impulseUp / 5);
    motion.releasePending = true;
    setTumbleTargets(animation, random, immediateTumble);

    // The second target update sets the orientation of the rebound.
    const oddTurn = roundToEven(animation.torso.target / pi) % 2 !== 0;
    const rateBound = oddTurn ? 2 : 3;
    animation.torso.rate = random.below(rateBound) + (oddTurn ? 2 : 4);
    setBodyJoint(animation.bodyJoints, 'headPitch', animation.bodyJoints.headPitch.target,
      random.below(rateBound) + (oddTurn ? 2 : 4));
    animation.bends.firstBendRate = random.below(rateBound) + rateBound;
    animation.bends.secondBendRate = random.below(rateBound) + rateBound;
    if (oddTurn) motion.impulseUp = single(motion.impulseUp * 1.4);
  }

  // EXE 0x1c0f9–0x1c366 adjusts the knee targets before the torso target.
  setBodyJoint(animation.bodyJoints, 'headPitch', animation.torso.target + random.below(15) / 10);
  const bendTarget = () => single(animation.torso.target + random.below(5) / 20 * (random.below(3) - 1));
  const leading = bendTarget();
  const trailing = bendTarget();
  animation.bends.firstBendTarget = secondLeads ? trailing : leading;
  animation.bends.secondBendTarget = secondLeads ? leading : trailing;
  if (speed > 8) {
    const oddTurn = roundToEven(animation.torso.target / pi) % 2 !== 0;
    const offset = random.below(15) / 20;
    animation.torso.target = single(animation.torso.target + (oddTurn ? offset : -offset));
    for (const name of ['arm1Pitch', 'arm2Pitch']) {
      const joint = animation.bodyJoints[name];
      setBodyJoint(animation.bodyJoints, name, roundToEven((joint.value - (7 + random.below(10)) / 10) / pi) * pi);
    }
    for (const name of ['arm1Side', 'arm2Side']) setBodyJoint(animation.bodyJoints, name, 0.8 + random.below(5) / 10);
    for (const name of ['leg1Side', 'leg2Side']) setBodyJoint(animation.bodyJoints, name, 0.5 + random.below(5) / 10);
  }
}

function applyDelayedRebound(motion, animation, count, random) {
  if (motion.airborne || motion.speed <= 8 || animation.elapsed <= 0) return count;
  // EXE 0x1c368 checks the stored impulse even after three recomputations.
  if (count < 3) {
    count++;
    motion.impulseUp = single(0.24 * motion.velocityDown * motion.mass * (Math.cos(motion.impactAngle) + 0.5));
  }
  if (motion.impulseUp > 20) {
    motion.impulseUp = Math.max(100, Math.min(250, motion.impulseUp));
    motion.impulseX = single(-motion.impulseUp / 5);
    motion.releasePending = true;
    setTumbleTargets(animation, random, delayedTumble);
  }
  return count;
}

function advanceRolloutJoints(animation, dt) {
  const { firstSurfaceAngle, secondSurfaceAngle, yaw, secondYaw } = animation;
  animation.yaw = approach(yaw, animation.firstYawTarget, animation.firstYawRate, dt);
  animation.secondYaw = approach(secondYaw, animation.secondYawTarget, animation.secondYawRate, dt);
  animation.firstSurfaceAngle = approach(firstSurfaceAngle, animation.firstPitchTarget, animation.firstPitchRate, dt);
  animation.secondSurfaceAngle = approach(secondSurfaceAngle, animation.secondPitchTarget, animation.secondPitchRate, dt);
  animation.animationParameter = approach(animation.animationParameter, animation.stanceTarget, animation.stanceRate, dt);
  animation.secondExtension = approach(animation.secondExtension, animation.secondStanceTarget,
    animation.secondStanceRate ?? animation.stanceRate, dt);
  if (animation.bends) {
    const { firstBend, secondBend, firstBendTarget, secondBendTarget, firstBendRate, secondBendRate } = animation.bends;
    animation.bends = {
      ...animation.bends,
      firstBend: approach(firstBend, firstBendTarget, firstBendRate, dt),
      secondBend: approach(secondBend, secondBendTarget, secondBendRate, dt),
    };
  }
  if (animation.torso) {
    const torso = animation.torso;
    animation.torso = { ...torso, pitch: approach(torso.pitch, torso.target, torso.rate, dt) };
  }
  const { lean } = animation;
  animation.lean = { ...lean, value: approach(lean.value, lean.target, lean.rate, dt) };
  advanceBodyJoints(animation.bodyJoints, dt);
}

function selectRolloutTargets({ animation: previous, landingSide, landingOffset }, motion, { surfaceSlope }) {
  const { firstSurfaceAngle, secondSurfaceAngle, yaw, secondYaw } = previous;
  const animation = { ...previous, bodyJoints: { ...previous.bodyJoints } };
  if (!motion.airborne) {
    animation.firstPitchTarget = groundedPitchTarget(firstSurfaceAngle, yaw, motion.surfaceAngle);
    animation.secondPitchTarget = groundedPitchTarget(secondSurfaceAngle, secondYaw, motion.surfaceAngle);
    animation.firstPitchRate = animation.secondPitchRate = 3;
    animation.lean = { ...animation.lean, target: single(motion.surfaceAngle / 3 + 0.2), rate: 1 };
  }

  // EXE 0x1bc1b–0x1bd37. New templates write targets after ground alignment.
  if (!previous.impact.fallType) {
    if (previous.template === 7 && previous.elapsed > 0.5) {
      const slope = surfaceSlope(motion.x);
      if (slope > -0.6 && surfaceSlope(single(motion.x + 5)) >= slope) animation.template = 8;
    } else if (!motion.airborne && previous.template < 7 && previous.elapsed > 2) {
      animation.template = 7;
    } else if (!motion.airborne && previous.template < 7 && previous.elapsed >= 0.5) {
      // EXE 0x21e8e updates the landing pose against the slope until standing.
      const { firstBendTarget, secondBendTarget, torsoTarget } =
        groundedLandingTargets(motion.surfaceAngle, landingOffset, landingSide);
      animation.bends = { ...previous.bends, firstBendTarget, secondBendTarget, firstBendRate: 2, secondBendRate: 2 };
      animation.torso = { ...previous.torso, target: torsoTarget, rate: 1 };
      animation.firstYawTarget = animation.secondYawTarget = 0;
      animation.firstYawRate = animation.secondYawRate = 1;
      setLandingBodyTargets(animation.bodyJoints, motion.surfaceAngle);
    }
  }
  if (animation.template !== previous.template) {
    const targets = animation.template === 7 ? standing : braking;
    animation.elapsed = 0;
    animation.firstYawTarget = animation.secondYawTarget = targets.yaw;
    animation.firstYawRate = animation.secondYawRate = targets.yawRate;
    animation.stanceTarget = animation.secondStanceTarget = targets.extension;
    animation.stanceRate = animation.secondStanceRate = targets.stanceRate;
    animation.firstPitchTarget = animation.secondPitchTarget = 0;
    animation.firstPitchRate = animation.secondPitchRate = single(0.1);
    animation.bends = { ...previous.bends, firstBendTarget: 1.5, secondBendTarget: 1.5, firstBendRate: 1, secondBendRate: 1 };
    animation.torso = { ...previous.torso, target: targets.torso, rate: 2 };
    animation.lean = { ...animation.lean, target: 0, rate: 1 };
    selectBodyTemplate(animation.bodyJoints, animation.template);
  }
  return animation;
}

// Steps the 70 Hz numerical rollout with the normal Replay Studio draw order.
export function stepSkiRollout(previous, course = previous.course) {
  if (previous.status !== 'rolling') return previous;
  const animation = previous.animation;
  const tick = previous.tick + 1;
  const wind = stepWind(previous.wind, tick);
  const motion = stepSkiMotion({
    ...previous.motion, pose: previous.pose, bodyScale: animation.bodyScale,
    firstSurfaceAngle: animation.firstSurfaceAngle, secondSurfaceAngle: animation.secondSurfaceAngle,
    groundAnimation: animation.template, windSpeed: wind.speed, windAngle: wind.angle,
  }, course);
  const flightStyle = previous.flightStyle && advanceFlightStyle(previous.flightStyle, previous, motion);
  const { fallType, penalty } = animation.impact;
  const release = previous.phase === 11 && fallType && animation.elapsed > 0.8 * (1 - penalty / 900);
  const tumbling = previous.phase === 12;
  const slidingOffSurface = motion.leftGround && fallType;
  const random = release || tumbling || slidingOffSurface ? new GameRandom(wind.seed) : null;
  const nextAnimation = selectRolloutTargets(previous, motion, course);
  if (slidingOffSurface) setTumbleTargets(nextAnimation, random, dropTumble); // EXE 0x2124b–0x21268.
  let delayedReboundCount = previous.delayedReboundCount;
  if (release) {
    // Apply the queued impulse on the next motion step (EXE 0x1b605–0x1b68c).
    const impulse = single(0.4 * motion.velocityDown * motion.mass * (Math.cos(motion.impactAngle) + 0.5));
    motion.impulseUp = Math.max(150, Math.min(300, impulse));
    motion.impulseX = single(-motion.impulseUp / 5);
    motion.releasePending = true;
    setFirstReboundTargets(nextAnimation, random);
  } else if (tumbling) {
    if (motion.touchedGround) applyRecontactTumble(motion, nextAnimation, previous.landingSide, random);
    delayedReboundCount = applyDelayedRebound(motion, nextAnimation, delayedReboundCount, random);
  }
  if (motion.airborne && nextAnimation.phase === 11) {
    // The normal airborne pitch update still runs before phase 12 begins.
    Object.assign(nextAnimation, airbornePitchTargets(animation, { ...motion, phase: 11 }, course).targets);
  }
  if (fallType) nextAnimation.lean = { ...nextAnimation.lean, target: motion.surfaceAngle, rate: 1 };
  nextAnimation.elapsed = single(nextAnimation.elapsed + motion.timeStep);
  advanceRolloutJoints(nextAnimation, motion.timeStep);
  return {
    ...previous, tick, wind: random ? { ...wind, seed: random.seed } : wind, motion, delayedReboundCount,
    phase: nextAnimation.phase, pose: release ? 0.5 : previous.pose,
    status: rolloutStatus(motion), animation: nextAnimation, ...(flightStyle && { flightStyle }),
  };
}
