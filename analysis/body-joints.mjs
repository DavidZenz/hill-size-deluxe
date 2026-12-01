const single = Math.fround;

// Visual joint targets selected by the native templates at EXE 0x22105.
// A zero rate writes the current value immediately. Positive rates approach
// the target on subsequent calls to the joint step at EXE 0x2246d.
const templates = [
  null,
  [[0.149, 0], [1.134, 0], [1.008, 0], [0.262, 0], [0.96, 0]],
  [[0.149, 0], [0.934, 2], [0.308, 3], [0.262, 0], [0.9, 1]],
  [[0.209, 0], [0.534, 2], [-0.108, 3], [0.262, 0], [1, 0]],
  [[0.149, 2], [0.534, 0], [-0.108, 0], [0.262, 0], [1, 0]],
  [[0.27, 2], [0.534, 0], [0.15, 0.5], [0.262, 0], [1, 0]],
  [[0.17, 2], [1.4, 0], [1.02, 1.5], [0.662, 1], [0.9, 0.3]],
  [[0.19, 2], [1.5, 0], [1.26, 2.3], [0.562, 1], [0.98, 0.3]],
  [[0.55, 1], [1.4, 0], [1.32, 4], [0.662, 4], [0.9, 0.3]],
];

export function approach(current, target, rate, dt) {
  const delta = target - current;
  const step = rate * dt;
  if (delta === 0) return current;
  if (Math.abs(delta) <= Math.abs(step)) return target;
  return single(current + Math.sign(delta) * step);
}

export function setBodyJoint(joints, name, target, rate = joints[name].rate) {
  joints[name] = { value: joints[name].value, target: single(target), rate: single(rate) };
}

export function selectBodyTemplate(joints, template) {
  const [legSide, head, armPitch, armSide, armLength] = templates[template];
  const channels = {
    leg1Side: legSide, leg2Side: legSide, headPitch: head,
    arm1Pitch: armPitch, arm2Pitch: template === 8 ? [armPitch[0], 3] : armPitch,
    arm1Side: armSide, arm2Side: template === 8 ? [armSide[0], 3] : armSide,
    arm1Length: armLength, arm2Length: armLength,
  };
  for (const [name, [value, rate]] of Object.entries(channels)) {
    const target = name.endsWith('Length') ? single(single(value) * 0.74) : single(value);
    joints[name] = rate === 0 ? { value: target, target: joints[name]?.target ?? 0, rate }
      : { value: joints[name].value, target, rate: single(rate) };
  }
  return joints;
}

export function advanceBodyJoints(joints, dt) {
  for (const [name, { value, target, rate }] of Object.entries(joints)) {
    const next = approach(value, target, rate, dt);
    if (next !== value) joints[name] = { value: next, target, rate };
  }
  return joints;
}

export function setFlightBodyTargets(joints, pose, wobble) {
  setBodyJoint(joints, 'headPitch', 0.8 + pose, 10);
  setBodyJoint(joints, 'arm1Pitch', 0.15 + pose * 0.5 + wobble[2], 10);
  setBodyJoint(joints, 'arm2Pitch', 0.15 + pose * 0.5 + wobble[3], 10);
  for (const name of ['arm1Side', 'arm2Side']) setBodyJoint(joints, name, 0.3 + pose * 0.5, 10);
}

export function setLandingBodyTargets(joints, slope) {
  for (const name of ['arm1Pitch', 'arm2Pitch']) setBodyJoint(joints, name, 3.5 + 0.2 * slope, 3);
  for (const name of ['arm1Length', 'arm2Length']) setBodyJoint(joints, name, 0.518, 1);
  for (const name of ['arm1Side', 'arm2Side']) setBodyJoint(joints, name, 1.3, 3);
  for (const name of ['leg1Side', 'leg2Side']) setBodyJoint(joints, name, 0.18, 1.3);
}
