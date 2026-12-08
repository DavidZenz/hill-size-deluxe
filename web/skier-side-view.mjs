import { MathUtils, Vector3 } from 'three';
import { forEachTrackKnot } from './snow-clearance.mjs';

const clearanceRange = 8;

function skiClearance({ tail, tip }, origin, landing) {
  const startX = origin.x + tail.x;
  const endX = origin.x + tip.x;
  const clearanceAt = (x, progress) => origin.y + MathUtils.lerp(tail.y, tip.y, progress) - landing.topAt(x);
  let clearance = Math.min(clearanceAt(startX, 0), clearanceAt(endX, 1));
  // The blade and the rendered snow are linear between track knots.
  forEachTrackKnot(startX, endX, [landing], (x, progress) => {
    clearance = Math.min(clearance, clearanceAt(x, progress));
  });
  return Math.max(0, clearance);
}

export function createSkierSideView(panel) {
  const canvas = panel?.querySelector('canvas');
  const context = canvas?.getContext('2d');
  if (!context) return;

  const readout = panel.querySelector('strong');
  const width = canvas.width / 2;
  const height = canvas.height / 2;
  const shoulders = new Vector3();
  const sides = [0, 1].map(() => ({
    knee: new Vector3(), boot: new Vector3(), elbow: new Vector3(), hand: new Vector3(),
    tail: new Vector3(), tip: new Vector3(),
  }));
  const [left, right] = sides;
  const sidePoints = sides.flatMap(side => Object.values(side));

  function line(color, thickness, start, ...points) {
    context.strokeStyle = color;
    context.lineWidth = thickness;
    context.beginPath();
    context.moveTo(start.x, start.y);
    for (const point of points) context.lineTo(point.x, point.y);
    context.stroke();
  }

  function drawSnow(landing, origin, centerX, scale, minY) {
    const halfWidth = width / (2 * scale);
    const startX = Math.max(landing.min, origin.x + centerX - halfWidth);
    const endX = Math.min(landing.max, origin.x + centerX + halfWidth);
    const snowY = x => landing.topAt(x) - origin.y;
    context.beginPath();
    context.moveTo(startX - origin.x, snowY(startX));
    forEachTrackKnot(startX, endX, [landing], x => context.lineTo(x - origin.x, snowY(x)));
    context.lineTo(endX - origin.x, snowY(endX));
    context.strokeStyle = '#8badbd';
    context.lineWidth = 1.5 / scale;
    context.stroke();
    const bottom = Math.min(minY, snowY(startX), snowY(endX)) - height / scale;
    context.lineTo(endX - origin.x, bottom);
    context.lineTo(startX - origin.x, bottom);
    context.fillStyle = '#8badbd33';
    context.fill();
  }

  return ({ upper, head, skis, legs, arms }, origin, landing, motion) => {
    const hip = upper.position;
    const helmet = head.position;
    upper.updateMatrix();
    shoulders.set(0, 0.49, 0).applyMatrix4(upper.matrix);
    for (const [index, side] of sides.entries()) {
      const ski = skis[index];
      ski.updateMatrix();
      side.knee.set(0, 0.5, 0).applyMatrix4(legs[index][0].matrix);
      side.boot.copy(ski.position);
      side.elbow.set(0, 0.5, 0).applyMatrix4(arms[index][0].matrix);
      side.hand.set(0, 0.5, 0).applyMatrix4(arms[index][1].matrix);
      side.tail.set(-0.925, -0.0125, 0).applyMatrix4(ski.matrix);
      side.tip.set(1.625, -0.0125, 0).applyMatrix4(ski.matrix);
    }

    const overLanding = landing && origin.x > landing.min && origin.x <= landing.max;
    const rearOfSkis = origin.x + Math.min(left.tail.x, left.tip.x, right.tail.x, right.tip.x);
    const approaching = overLanding && motion.airborne && !motion.touchedGround
      && rearOfSkis > landing.min
      && motion.velocityDown + motion.velocityX * landing.slopeAt(origin.x) > 0;
    const clearance = approaching ? Math.min(skiClearance(left, origin, landing), skiClearance(right, origin, landing)) : Infinity;
    const showClearance = clearance <= clearanceRange;
    const showSnow = showClearance || (overLanding && motion.touchedGround);

    // Project the posed model along the lateral axis, with downhill to the right.
    let minX = hip.x, maxX = hip.x, minY = hip.y, maxY = hip.y;
    for (const point of [shoulders, helmet, ...sidePoints]) {
      minX = Math.min(minX, point.x);
      maxX = Math.max(maxX, point.x);
      minY = Math.min(minY, point.y);
      maxY = Math.max(maxY, point.y);
    }
    const centerX = (minX + maxX) / 2;
    if (showSnow) {
      const snowX = origin.x + centerX + 0.2 * (maxX - minX);
      const snowY = landing.topAt(snowX) - origin.y;
      const snowBlend = motion.touchedGround ? 1 : 1 - MathUtils.smoothstep(clearance, 1.3, 4);
      minY = MathUtils.lerp(minY, Math.min(minY, snowY), snowBlend);
    }
    const scale = Math.min(37, (width - 24) / (maxX - minX), (height - 24) / (maxY - minY));
    context.setTransform(2, 0, 0, 2, 0, 0);
    context.clearRect(0, 0, width, height);
    context.translate(width / 2 - scale * centerX, (height + scale * (minY + maxY)) / 2);
    context.scale(scale, -scale);
    context.lineCap = context.lineJoin = 'round';

    if (showSnow) drawSnow(landing, origin, centerX, scale, minY);
    line('#698492', 0.12, left.tail, left.tip);
    line('#698492', 0.15, hip, left.knee, left.boot);
    line('#698492', 0.11, shoulders, left.elbow, left.hand);
    line('#c4e8ec', 0.09, right.tail, right.tip);
    line('#b3ceda', 0.17, hip, right.knee, right.boot);
    line('#c4e8ec', 0.12, shoulders, right.elbow, right.hand);
    line('#67ded1', 0.29, hip, shoulders);
    context.fillStyle = '#eef5f7';
    context.beginPath();
    context.arc(helmet.x, helmet.y, 0.145, 0, 2 * Math.PI);
    context.fill();

    const skiX = right.tip.x - right.tail.x;
    const skiY = right.tip.y - right.tail.y;
    const skiLength = Math.hypot(skiX, skiY);
    let label = '—';
    if (skiLength * scale >= 2 && shoulders.distanceTo(hip) * scale >= 2) {
      const skiAngle = Math.atan2(skiY, skiX);
      const torsoAngle = Math.atan2(shoulders.y - hip.y, shoulders.x - hip.x);
      const difference = torsoAngle - skiAngle;
      const sweep = Math.atan2(Math.sin(difference), Math.cos(difference));
      label = `${Math.round(MathUtils.radToDeg(Math.abs(sweep)))}°`;

      context.setLineDash([0.06, 0.05]);
      line('#f6bc62', 0.035, hip, { x: hip.x + 0.67 * skiX / skiLength, y: hip.y + 0.67 * skiY / skiLength });
      context.setLineDash([]);
      context.beginPath();
      context.arc(hip.x, hip.y, 0.44, skiAngle, skiAngle + sweep, sweep < 0);
      context.stroke();
    }
    if (readout.textContent !== label) readout.textContent = label;
    return showClearance ? clearance : undefined;
  };
}
