import { MathUtils, Vector3 } from 'three';

const single = Math.fround;
const { clamp } = MathUtils;
const sides = [-1, 1];
const shoulderHeight = 0.49;
const bendAngles = Array.from({ length: 101 }, (_, index) =>
  single(Math.PI / 2 - Math.atan2(index, Math.sqrt(10000 - index * index))));

export function createSkierJoints() {
  const limb = () => ({ top: new Vector3(), middle: new Vector3(), end: new Vector3() });
  return {
    hip: new Vector3(),
    shoulders: new Vector3(),
    head: new Vector3(),
    legs: sides.map(limb),
    arms: sides.map(limb),
  };
}

function bendOffset(reach, fullReach) {
  // EXE 0x22821 indexes the native bend table with the rounded reach percent.
  const percent = reach * 100 / fullReach;
  const floor = Math.floor(percent);
  const index = percent - floor === 0.5 && floor % 2 === 0 ? floor : Math.round(percent);
  return bendAngles[clamp(index, 0, 100)];
}

function limbJoints({ top, middle, end }, pitch, splay, reach, lean, side, halfLength, elbow) {
  const angle = pitch + lean;
  const lateralScale = Math.cos(splay);
  end.set(
    single(top.x - Math.cos(angle) * reach * lateralScale),
    single(top.y - Math.sin(angle) * reach * lateralScale),
    single(top.z + side * Math.sin(splay) * reach),
  );
  const bend = single(pitch + (elbow ? 1 : -1) * bendOffset(reach, halfLength * 2)) + lean;
  middle.set(
    single(end.x + Math.cos(bend) * halfLength),
    single(end.y + Math.sin(bend) * halfLength * lateralScale),
    single((top.z + end.z) / 2),
  );
}

// Local pose from the native draw setup at EXE 0x22808–0x230fd.
// DSJ stores lateral/forward/height; Three.js uses forward/height/lateral.
export function positionSkierJoints(state, joints) {
  const { animation } = state;
  const { bodyJoints: body } = animation;
  const lean = animation.lean?.value ?? animation.posture.lean;
  const torso = animation.torso?.pitch ?? animation.posture.torso;
  const { firstBend, secondBend } = animation.bends ?? animation.posture;
  const legPitch = [firstBend, secondBend];
  const reach = [animation.animationParameter, animation.secondExtension];
  const legSide = [body.leg1Side.value, body.leg2Side.value];
  const lead = state.landingSide === 2 ? 1 : 0;
  const leadPitch = legPitch[lead] + lean;
  const leadReach = reach[lead] * Math.cos(legSide[lead]);
  const { hip, shoulders, head, legs, arms } = joints;
  hip.set(single(Math.cos(leadPitch) * leadReach), single(Math.sin(leadPitch) * leadReach), 0);
  shoulders.set(
    single(hip.x + Math.cos(torso + lean) * shoulderHeight),
    single(hip.y + Math.sin(torso + lean) * shoulderHeight),
    0,
  );
  const headAngle = body.headPitch.value - 0.3 + lean;
  head.set(single(shoulders.x + Math.cos(headAngle) * 0.24),
    single(shoulders.y + Math.sin(headAngle) * 0.24), 0);
  const armPitch = [body.arm1Pitch.value, body.arm2Pitch.value];
  const armSide = [body.arm1Side.value, body.arm2Side.value];
  const armReach = [body.arm1Length.value, body.arm2Length.value];
  for (const [index, side] of sides.entries()) {
    const leg = legs[index];
    leg.top.copy(hip);
    limbJoints(leg, legPitch[index], legSide[index], reach[index], lean, side, 0.54, false);
    const arm = arms[index];
    arm.top.copy(shoulders);
    arm.top.z = side * 0.22;
    limbJoints(arm, armPitch[index], armSide[index], armReach[index], lean, side, 0.37, true);
  }
}

export function setSkiDirection(ski, pitch, yaw, side) {
  // The native renderer projects pitch and signed yaw independently into
  // the ski centerline. Infer the rigid mesh orientation from that direction.
  const forward = Math.cos(yaw) * Math.cos(pitch);
  const lateral = side * Math.sin(yaw);
  const angle = Math.atan2(Math.sin(pitch), Math.hypot(forward, lateral));
  ski.rotation.set(0, Math.atan2(-lateral, forward), angle, 'YXZ');
}
