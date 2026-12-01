import { GameRandom } from './game-random.mjs';
import { advanceBodyJoints, approach, selectBodyTemplate, setBodyJoint, setFlightBodyTargets, setLandingBodyTargets } from './body-joints.mjs';

export { approach } from './body-joints.mjs';

const single = Math.fround;
const scaledStance = value => single(1.08 * single(value));
const stanceTargets = [0, 0.7, 0.8, 0.5, 1, 1, 0.9];
const stanceRates = [0, 0, 1, 1, 3, 3, 0.3];
const bendTargets = [0, 0, 0, 1.096, 0.48, 0.64];
const bendRates = [0, 0, 0, 3, 2.1, 2.1];
const torsoTargets = [0, 1.134, 0.534, -0.13, 0.087, 0.257, 0.9];
const torsoRates = [0, 0, 3, 3, 2, 2, 2];

export function groundedPitchTarget(pitch, yaw, surfaceAngle) {
  return single(Math.trunc(pitch / (2 * Math.PI)) % 2 * Math.PI + Math.cos(yaw) * surfaceAngle);
}

export function groundedLandingTargets(surfaceAngle, landingOffset, landingSide) {
  const leading = single(1.5 + (1.3 + 1.6 * surfaceAngle) * landingOffset);
  const trailing = single(1.49 + (1.3 * surfaceAngle - 1.3) * landingOffset);
  return {
    firstBendTarget: landingSide === 2 ? trailing : leading,
    secondBendTarget: landingSide === 2 ? leading : trailing,
    torsoTarget: single(1.2 - 0.6 * landingOffset + 0.3 * surfaceAngle),
  };
}

function touchdownYaw(random, penalty, fallType, landingSide) {
  function drawYaw() {
    const magnitude = penalty + random.below(penalty) / 2;
    const sign = random.below(2) * 2 - 1;
    if (magnitude === 0) return 0;
    return single(magnitude * (fallType === 3 || fallType === 4 ? 1 : sign) / 1300);
  }
  const trailing = drawYaw();
  const leading = drawYaw();
  return landingSide === 2 ? [trailing, leading] : [leading, trailing];
}

// EXE 0x1a544–0x1a730. A common average is added to each impact component.
// The last component over the fall threshold selects the fall type.
function touchdownImpact(previous, posture, input, takeoffX) {
  const { firstBend, firstBendTarget, torso, torsoTarget } = posture;
  const components = [
    single(14 * Math.sqrt(Math.abs(input.impactSpeed * Math.sin(input.impactAngle)))),
    single(92 * input.landingOffset),
    single(30 * Math.abs(torso - torsoTarget) + 40 * Math.abs(firstBend - firstBendTarget)),
    single(140 * (previous.yaw + previous.secondYaw)),
    single(50 * (2.16 - previous.animationParameter - previous.secondExtension)),
  ];
  // Before the lip, DOS starts with fall type 2 and sets the shared term to 40.
  // Each component can still override that fall type in the normal order.
  const beforeLip = input.x < takeoffX;
  const average = beforeLip ? 40 : single(components.reduce((sum, value) => sum + value, 0) / components.length);
  const fallType = components.reduce((type, value, index) => value + average > 60 ? index + 1 : type, beforeLip ? 2 : 0);
  const worst = Math.max(...components) + average;
  const floor = Math.floor(worst);
  const rounded = worst - floor === 0.5 && floor % 2 === 0 ? floor : Math.round(worst);
  const random = new GameRandom(input.randomSeed);
  const excess = Math.max(0, rounded - 42 - random.below(10));
  const penalty = fallType === 1 ? 500 : Math.min(700, excess * excess);
  const targets = touchdownYaw(random, penalty, fallType, input.landingSide);
  return { fallType, penalty, targets, armPitchFactors: [1 + random.below(5), 1 + random.below(5)] };
}

// Set the joint targets before evaluating impact. The flight controller can
// write targets on the contact tick before the result screen changes pose.
function selectPosture(previous, template, input) {
  const posture = { ...previous.posture };
  const { phase, pose, flightPose, surfaceAngle, landingSide, landingOffset = 0 } = input;
  if (template !== previous.template) {
    // The gate and start templates retain the initialized knee angles.
    if (template >= 3 && template < 6) {
      posture.firstBendTarget = posture.secondBendTarget = single(bendTargets[template]);
      posture.bendRate = single(bendRates[template]);
    }
    posture.torsoTarget = single(torsoTargets[template]);
    posture.torsoRate = torsoRates[template];
    posture.leanTarget = 0;
    posture.leanRate = template < 5 ? 0 : 1;
    if (posture.leanRate === 0) posture.lean = 0;
  }
  // Takeoff template selection follows ground alignment and can reset its
  // target on the same tick. The start and tuck templates precede alignment.
  const enteringTakeoff = template === 4 && previous.template !== template;
  if (!input.airborne && phase >= 2 && !enteringTakeoff) {
    posture.leanTarget = single(surfaceAngle / 3 + 0.2);
    posture.leanRate = 1;
  }
  if (phase === 6 || phase === 7 || flightPose !== undefined) {
    const controlledPose = flightPose ?? pose;
    posture.firstBendTarget = posture.secondBendTarget = single(0.64 + controlledPose);
    posture.bendRate = 10;
    // If both transitions occur on the same tick, the landing template writes
    // its torso target after flight controls.
    if (template !== 6 || template === previous.template) {
      posture.torsoTarget = single(0.257 + 0.8 * controlledPose);
      posture.torsoRate = 10;
    }
  }
  if (phase === 8 || (phase === 9 && previous.phase < 9)) {
    const slopeTerm = 1.6 * surfaceAngle * landingOffset;
    const leading = single(1.5 + 0.8 * landingOffset + slopeTerm);
    const trailing = single(1.5 - 0.7 * landingOffset + slopeTerm);
    posture.firstBendTarget = landingSide === 2 ? trailing : leading;
    posture.secondBendTarget = landingSide === 2 ? leading : trailing;
    posture.torsoTarget = single(1.4 - 0.3 * landingOffset + 0.3 * surfaceAngle);
    posture.bendRate = posture.torsoRate = 4;
  }
  return posture;
}

function advancePosture(posture, dt) {
  posture.firstBend = approach(posture.firstBend, posture.firstBendTarget, posture.bendRate, dt);
  posture.secondBend = approach(posture.secondBend, posture.secondBendTarget, posture.bendRate, dt);
  posture.torso = approach(posture.torso, posture.torsoTarget, posture.torsoRate, dt);
  posture.lean = approach(posture.lean, posture.leanTarget, posture.leanRate, dt);
  return posture;
}

// EXE 0x1b8b0–0x1bc19. Up to first contact, the lateral bend is
// symmetric and its cosine cancels in the ratio between the two legs.
function reachTargets(previous, x, landingSide, course) {
  const { firstBend, secondBend, lean } = previous.posture;
  const slope = course.surfaceSlope(x);
  const reach = bend => {
    const angle = single(bend + lean);
    return Math.sin(angle) - slope * Math.cos(angle);
  };
  const firstReach = reach(firstBend);
  const secondReach = reach(secondBend);
  const secondLeads = landingSide === 2;
  const leadReach = secondLeads ? secondReach : firstReach;
  const trailReach = secondLeads ? firstReach : secondReach;
  let lead = secondLeads ? previous.secondExtension : previous.animationParameter;
  let trail = trailReach === 0 ? single(1.08) : single(lead * leadReach / trailReach);
  if (trail < 0.216 || trail > 1.08) {
    trail = single(Math.min(1.08, Math.max(0.216, trail)));
    lead = leadReach === 0 ? single(1.08)
      : single(Math.min(1.08, Math.max(0.216, trail * trailReach / leadReach)));
  }
  return secondLeads ? [trail, lead] : [lead, trail];
}

export function createJumpAnimation(initialSurfaceAngle) {
  const pitch = single(initialSurfaceAngle);
  const extension = scaledStance(0.7);
  return {
    phase: 1, template: 1, elapsed: 0, yaw: 0, secondYaw: 0,
    firstSurfaceAngle: pitch, secondSurfaceAngle: pitch,
    firstPitchTarget: 0, secondPitchTarget: 0, firstPitchRate: 0, secondPitchRate: 0,
    bodyScale: 0.5, animationParameter: extension, secondExtension: extension,
    bodyJoints: selectBodyTemplate({}, 1),
    stanceTarget: 0, secondStanceTarget: 0, stanceRate: 0,
    posture: {
      firstBend: single(1.396), secondBend: single(1.396), torso: single(1.134), lean: 0,
      firstBendTarget: 0, secondBendTarget: 0, torsoTarget: 0,
      bendRate: 0, torsoRate: 0, leanTarget: 0, leanRate: 0,
    },
  };
}

export function airbornePitchTargets(previous, { phase, pose, wobble, surfaceAngle, x, height }, course) {
  const heightAt = course.flightSurfaceHeight ?? course.surfaceHeight;
  const behind = heightAt.call(course, single(x - 1));
  const closeToGround = behind > height;
  const blend = closeToGround ? single((behind - height) / (behind - heightAt.call(course, x))) : 0;
  const firstCosine = Math.cos(previous.yaw);
  const secondCosine = Math.cos(previous.secondYaw);
  const firstPitchTarget = phase < 8
    ? single(surfaceAngle * blend + (pose / 4 + wobble[0] + 0.2) * (1 - blend) * firstCosine)
    : single(surfaceAngle * firstCosine);
  const secondPitchTarget = phase < 8
    ? single(surfaceAngle * blend + (pose / 4 + wobble[1] + 0.2) * (1 - blend) * secondCosine)
    : single(surfaceAngle * secondCosine);
  const descentRate = single(blend * 10 + 0.25);
  return { closeToGround, targets: {
    firstPitchTarget, secondPitchTarget,
    firstPitchRate: firstPitchTarget > previous.firstSurfaceAngle ? 5 : descentRate,
    secondPitchRate: secondPitchTarget > previous.secondSurfaceAngle ? 5 : descentRate,
  } };
}

// Reconstructs the channels consumed by jump physics on the approach, flight
// and first contact.
export function advanceJumpAnimation(previous, input, course = input.course) {
  const { phase, pose, surfaceAngle, x, landingOffset = 0 } = input;
  const dt = single(input.timeStep);
  let { template, elapsed } = previous;
  const enteredTakeoff = input.enteredTakeoff ?? (previous.phase < 4 && phase >= 4 && phase < 11);
  if (previous.phase === 1 && phase === 2) {
    template = 2;
    elapsed = 0;
  } else if ((phase === 2 || phase === 3) && template === 2 && elapsed >= 0.2) {
    template = 3;
    elapsed = 0;
  }
  if (enteredTakeoff) {
    template = 4;
    elapsed = 0;
  }
  if (phase >= 6 && phase <= 7 && template < 5) {
    template = 5;
    elapsed = 0;
  }
  const firstContact = previous.phase < 11 && phase === 11;
  const unpreparedContact = firstContact && previous.phase < 8 && !input.landingSide;
  if (phase >= 8 && previous.phase < 8 && !unpreparedContact) template = 6;
  if (firstContact) elapsed = 0;
  const posture = selectPosture(previous, template, input);
  const bodyJoints = { ...previous.bodyJoints };
  const flightPose = input.flightPose ?? (phase === 6 || phase === 7 ? pose : undefined);
  const changesTemplate = template !== previous.template;
  if (changesTemplate && template !== 6) selectBodyTemplate(bodyJoints, template);
  if (flightPose !== undefined) setFlightBodyTargets(bodyJoints, flightPose, input.wobble);
  if (changesTemplate && template === 6) selectBodyTemplate(bodyJoints, template);

  const initialTarget = scaledStance(stanceTargets[template]);
  let { stanceTarget = initialTarget, secondStanceTarget = initialTarget,
    stanceRate = single(stanceRates[template]) } = previous;
  if (template !== previous.template) {
    stanceTarget = secondStanceTarget = initialTarget;
    stanceRate = single(stanceRates[template]);
  }
  let firstYawTarget = 0, secondYawTarget = 0;
  let firstYawRate = 2, secondYawRate = 2;
  let impact = null;
  let { firstPitchTarget, secondPitchTarget, firstPitchRate, secondPitchRate } = previous;

  // Physical release can precede the flight animation. Ground alignment then
  // stops writing pitch targets, but the joints keep advancing toward them.
  if (!input.airborne && phase >= 2) {
    firstPitchTarget = groundedPitchTarget(previous.firstSurfaceAngle, previous.yaw, surfaceAngle);
    secondPitchTarget = groundedPitchTarget(previous.secondSurfaceAngle, previous.secondYaw, surfaceAngle);
    firstPitchRate = secondPitchRate = 3;
  }

  if (enteredTakeoff) {
    firstPitchTarget = secondPitchTarget = 0;
    firstPitchRate = secondPitchRate = 4;
  } else if (template === 6 && previous.template !== 6) {
    // Landing preparation selects a template after the ground-alignment call.
    // On the contact tick the airborne pitch update cannot replace its targets.
    firstPitchTarget = secondPitchTarget = 0;
    firstPitchRate = secondPitchRate = single(0.1);
  }
  if (input.airborne && phase >= 6 && phase <= 10) {
    const { targets, closeToGround } = airbornePitchTargets(previous, input, course);
    ({ firstPitchTarget, secondPitchTarget, firstPitchRate, secondPitchRate } = targets);
    if (phase < 8) firstYawTarget = secondYawTarget = single(0.42 - pose / 3);
    if (closeToGround) {
      [stanceTarget, secondStanceTarget] = reachTargets(previous, x, input.landingSide, course);
      stanceRate = 1.5;
    }
  } else if (firstContact) {
    const { fallType, penalty, targets, armPitchFactors } = touchdownImpact(previous, posture, input, course.takeoffX);
    impact = { fallType, penalty };
    [firstYawTarget, secondYawTarget] = targets;
    firstYawRate = single(0.3 + 5 * firstYawTarget);
    secondYawRate = single(0.3 + 5 * secondYawTarget);
    if (fallType < 4) {
      const tuckOnImpact = fallType === 1 || fallType === 2;
      // EXE 0x1a730 replaces the regular landing targets for types 1 and 2.
      stanceTarget = secondStanceTarget = tuckOnImpact ? single(0.432)
        : single((landingOffset * 0.5 + 0.6) * 1.08);
      stanceRate = tuckOnImpact ? 1 : 2;
      Object.assign(posture, groundedLandingTargets(surfaceAngle, landingOffset, input.landingSide));
      posture.bendRate = 2;
      setLandingBodyTargets(bodyJoints, surfaceAngle);
    }
    posture.torsoTarget = single(posture.torsoTarget - Math.abs(firstYawTarget) - Math.abs(secondYawTarget));
    posture.torsoRate = 3;
    if (fallType) {
      posture.leanTarget = surfaceAngle;
      posture.leanRate = 1;
    }
    setBodyJoint(bodyJoints, 'leg1Side', 0.24 + firstYawTarget, 3);
    setBodyJoint(bodyJoints, 'leg2Side', 0.24 + secondYawTarget, 3);
    const yawMagnitude = Math.abs(firstYawTarget) + Math.abs(secondYawTarget);
    setBodyJoint(bodyJoints, 'arm1Pitch', bodyJoints.arm1Pitch.target + yawMagnitude * armPitchFactors[0], 5);
    setBodyJoint(bodyJoints, 'arm2Pitch', bodyJoints.arm2Pitch.target + yawMagnitude * armPitchFactors[1], 5);
  }

  return {
    phase, template, elapsed: single(elapsed + dt),
    yaw: approach(previous.yaw, firstYawTarget, firstYawRate, dt),
    secondYaw: approach(previous.secondYaw, secondYawTarget, secondYawRate, dt),
    ...(firstContact && { firstYawTarget, secondYawTarget, firstYawRate, secondYawRate }),
    firstPitchTarget, secondPitchTarget, firstPitchRate, secondPitchRate,
    firstSurfaceAngle: approach(previous.firstSurfaceAngle, firstPitchTarget, firstPitchRate, dt),
    secondSurfaceAngle: approach(previous.secondSurfaceAngle, secondPitchTarget, secondPitchRate, dt),
    bodyScale: phase >= 4 ? 1 : 0.5,
    bodyJoints: advanceBodyJoints(bodyJoints, dt),
    stanceTarget, secondStanceTarget, stanceRate,
    impact,
    animationParameter: approach(previous.animationParameter, stanceTarget, stanceRate, dt),
    secondExtension: approach(previous.secondExtension ?? previous.animationParameter, secondStanceTarget, stanceRate, dt),
    posture: advancePosture(posture, dt),
  };
}
