import { MathUtils } from 'three';

const { clamp, lerp } = MathUtils;
const classicDistance = 20;
const classicHorizontalScale = 14;
const classicVerticalScale = classicHorizontalScale * 200 / 240;
const classicViewportHeight = 200;
const classicHorizon = 35;

export function setCameraProjection(camera, mode) {
  camera.near = mode === 'first-person' ? 0.045 : 0.36;
  if (mode === 'classic') {
    const halfHeight = classicViewportHeight / 2;
    camera.fov = MathUtils.radToDeg(2 * Math.atan(halfHeight / (classicDistance * classicVerticalScale)));
    const width = classicViewportHeight * camera.aspect;
    camera.setViewOffset(width, classicViewportHeight, 0, halfHeight - classicHorizon, width, classicViewportHeight);
  } else {
    camera.fov = mode === 'first-person' ? 72 : 45;
    camera.clearViewOffset();
  }
}

export function setCameraTargets(mode, run, geometry, track, eyes, alpha, position, target) {
  const motion = run.state.motion;
  const { x, height } = motion;
  const { takeoffX, inrunHeight } = geometry;
  if (mode === 'first-person') {
    position.copy(eyes);
    position.y = Math.max(eyes.y, track.topAt(eyes.x) + 0.35);
    const flight = motion.airborne && !run.state.animation.impact?.fallType;
    const gaze = flight
      ? clamp(-0.55 * motion.velocityDown / Math.max(1, motion.velocityX) - 0.06, -0.62, 0.06)
      : clamp(geometry.surfaceSlope(x) - 0.22, -0.76, 0.06);
    target.set(position.x + 15, position.y + 15 * gaze, position.z);
    return;
  }
  if (mode === 'classic') {
    const skierX = lerp(run.previous.motion.x, x, alpha);
    const skierHeight = lerp(run.previous.motion.height, height, alpha);
    // DOS pans by 14 pixels per unit horizontally and 14 * 200 / 240 vertically.
    // A vertical lens shift keeps the camera side-on while showing the slope from above.
    position.set(skierX + 9 / classicHorizontalScale, skierHeight + 58 / classicVerticalScale, classicDistance);
    target.set(position.x, position.y, 0);
    return;
  }
  const opening = run.ticks < 65;
  if (mode === 'wide' || opening) {
    const openingX = opening ? takeoffX * 0.64 : x + 13;
    const elevation = opening ? inrunHeight(takeoffX * 0.51) : height - 2;
    const spacing = opening ? 32 + takeoffX * 0.58 : 67;
    position.set(openingX - 28, elevation + 20, spacing);
    target.set(openingX + (opening ? takeoffX * 0.11 : 0), elevation - 9, 0);
  } else {
    position.set(x - 12, height + 10, 27);
    target.set(x + 12, height - 5, 0);
  }
}
