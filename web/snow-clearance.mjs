import { MathUtils, Vector3 } from 'three';

const clearanceAt = blend => MathUtils.lerp(0.04, 0.003, blend);

function localVertices(group, edges) {
  const points = [];
  const indices = new Map();
  for (const mesh of group.children) {
    mesh.updateMatrix();
    const positions = mesh.geometry.getAttribute('position');
    const vertexIndices = [];
    for (let index = 0; index < positions.count; index++) {
      const point = new Vector3().fromBufferAttribute(positions, index).applyMatrix4(mesh.matrix);
      const key = point.toArray().join(',');
      if (!indices.has(key)) {
        indices.set(key, points.length);
        points.push(point);
      }
      if (edges) vertexIndices.push(indices.get(key));
    }
    if (edges) {
      for (const [first, second] of meshEdges(mesh.geometry)) {
        edges.push([vertexIndices[first], vertexIndices[second]]);
      }
    }
  }
  return points;
}

// Zero is the safe end of the range. Subdivide finely so the fitted angle
// does not advance in visible steps as the clearance boundary moves.
function lastClearFraction(marginAt) {
  if (marginAt(1) >= 0) return 1;
  let low = 0, high = 1;
  for (let iteration = 0; iteration < 14; iteration++) {
    const middle = (low + high) / 2;
    if (marginAt(middle) >= 0) low = middle;
    else high = middle;
  }
  return low;
}

function liftAtLip(crossings, x, y, lip, clearanceHeight) {
  let lift = 0;
  for (const [first, second] of crossings) {
    const a = x[first], b = x[second];
    if ((a <= lip) === (b <= lip)) continue;
    const height = MathUtils.lerp(y[first], y[second], (lip - a) / (b - a));
    lift = Math.max(lift, clearanceHeight - height);
  }
  return lift;
}

export function forEachTrackKnot(fromX, toX, sections, visit) {
  if (fromX === toX) return;
  const minX = Math.min(fromX, toX), maxX = Math.max(fromX, toX);
  for (const section of sections) {
    const step = (section.max - section.min) / section.segments;
    const start = Math.max(0, Math.ceil((minX - section.min) / step));
    const end = Math.min(section.segments, Math.floor((maxX - section.min) / step));
    for (let index = start; index <= end; index++) {
      const x = index === section.segments ? section.max : section.min + step * index;
      if (x > minX && x < maxX) visit(x, (x - fromX) / (toX - fromX));
    }
  }
}

// Fit the rigid ski to the clearance shared by the blade and shin, and
// keep the tip near its saved height where that clearance allows it.
export function createSkiContact(ski, shin) {
  const edges = [];
  const corners = localVertices(ski, edges);
  const cornerX = new Float64Array(corners.length);
  const cornerY = new Float64Array(corners.length);
  const tipReach = Math.max(...corners.map(point => point.x));
  const sideReach = Math.max(...corners.map(point => Math.abs(point.z)));
  const shinPositions = shin.geometry.getAttribute('position');
  const bindingRing = [];
  const ringIndices = new Map();
  for (let index = 0; index < shinPositions.count; index++) {
    if (shinPositions.getY(index) <= 0) continue;
    ringIndices.set(index, bindingRing.length);
    bindingRing.push(new Vector3().fromBufferAttribute(shinPositions, index));
  }
  const ringEdges = meshEdges(shin.geometry)
    .filter(([a, b]) => ringIndices.has(a) && ringIndices.has(b))
    .map(([a, b]) => [ringIndices.get(a), ringIndices.get(b)]);
  const ringX = new Float64Array(bindingRing.length);
  const ringY = new Float64Array(bindingRing.length);
  const vertex = new Vector3();

  return (origin, track, blend) => {
    const clearance = clearanceAt(blend);
    const bindingX = origin.x + ski.position.x;
    const bindingY = origin.y + ski.position.y;
    const facingX = Math.cos(ski.rotation.y);
    const facingZ = Math.sin(ski.rotation.y);
    const desiredPitch = ski.rotation.z;
    const lip = track.inrun.max;
    const lipClearance = track.inrun.topAt(lip) + clearance;
    const sections = [track.inrun, track.landing];
    let lipOverlap;
    const liftAt = (pitch, xDirection = facingX, zDirection = facingZ, exact = false) => {
      const c = Math.cos(pitch), s = Math.sin(pitch);
      let rise = 0;
      let minX = Infinity, maxX = -Infinity;
      for (let index = 0; index < corners.length; index++) {
        const { x, y, z } = corners[index];
        const px = bindingX + xDirection * (c * x - s * y) + zDirection * z;
        const py = bindingY + s * x + c * y;
        cornerX[index] = px;
        cornerY[index] = py;
        minX = Math.min(minX, px);
        maxX = Math.max(maxX, px);
        rise = Math.max(rise, track.topAt(px) + clearance - py);
      }
      // Vertices alone drop their inrun constraint too early at the lip.
      // The part of an edge still over the upper slope must clear it too.
      lipOverlap = Math.min(lip - minX, maxX - lip);
      if (lipOverlap > 0) rise = Math.max(rise, liftAtLip(edges, cornerX, cornerY, lip, lipClearance));
      if (exact) {
        for (const [first, second] of edges) {
          forEachTrackKnot(cornerX[first], cornerX[second], sections, (x, alpha) => {
            const height = MathUtils.lerp(cornerY[first], cornerY[second], alpha);
            rise = Math.max(rise, track.topAt(x) + clearance - height);
          });
        }
      }
      return rise;
    };
    const desiredLift = liftAt(desiredPitch);
    const lipContact = MathUtils.smoothstep(lipOverlap, 0, 0.015);
    let shinLift = 0;
    let minRingX = Infinity, maxRingX = -Infinity;
    for (const [index, point] of bindingRing.entries()) {
      vertex.copy(point).applyMatrix4(shin.matrix).add(origin);
      ringX[index] = vertex.x;
      ringY[index] = vertex.y;
      minRingX = Math.min(minRingX, vertex.x);
      maxRingX = Math.max(maxRingX, vertex.x);
      shinLift = Math.max(shinLift, track.topAt(vertex.x) + clearance - vertex.y);
    }
    if (minRingX <= lip && maxRingX > lip) {
      shinLift = Math.max(shinLift, liftAtLip(ringEdges, ringX, ringY, lip, lipClearance));
      let landingLift = 0;
      for (let index = 0; index < ringX.length; index++) {
        landingLift = Math.max(landingLift, track.landing.topAt(ringX[index]) + clearance - ringY[index]);
      }
      // The last corner can lose the full height of the ledge in one step.
      // Taper its influence on pitch across the footprint of the binding ring.
      const onInrun = MathUtils.smoothstep(lip - minRingX, 0, Math.min(0.06, maxRingX - minRingX));
      shinLift = MathUtils.lerp(Math.min(landingLift, shinLift), shinLift, onInrun);
    }

    let fittedPitch = desiredPitch;
    if (shinLift > desiredLift + 0.002) {
      // The leg must lift the binding, but the rigid ski can keep its tip
      // closer to the original height while there is room beneath the blade.
      const tipHeight = pitch => bindingY + tipReach * Math.sin(pitch)
        - track.topAt(bindingX + tipReach * facingX * Math.cos(pitch));
      const target = Math.max(clearance, tipHeight(desiredPitch));
      const limit = Math.max(-Math.PI / 2, desiredPitch - 0.35);
      const fraction = lastClearFraction(amount => {
        const pitch = MathUtils.lerp(desiredPitch, limit, amount);
        return Math.min(shinLift - liftAt(pitch), tipHeight(pitch) + shinLift - target);
      });
      const shinBlend = MathUtils.smoothstep(shinLift - desiredLift, 0.002, 0.02);
      fittedPitch = MathUtils.lerp(desiredPitch, limit, fraction * blend * shinBlend);
    } else if (desiredLift > 0.002) {
      const surfacePitch = Math.atan(track.slopeAt(bindingX) * facingX);
      const targetLift = Math.max(liftAt(surfacePitch), shinLift);
      if (desiredLift > targetLift + 0.002) {
        // Keep the closest tilt along the path toward the snow.
        const fraction = lastClearFraction(amount =>
          targetLift + 0.002 - liftAt(MathUtils.lerp(surfacePitch, desiredPitch, amount)));
        // Let the ski return to its saved pitch as the ledge clearance runs out.
        const lipBlend = MathUtils.lerp(1, MathUtils.smoothstep(desiredLift, 0, tipReach * 0.2), lipContact);
        fittedPitch = MathUtils.lerp(desiredPitch, surfacePitch, (1 - fraction) * blend * lipBlend);
      }
    }
    ski.rotation.z = fittedPitch;

    const edgeDistance = bindingX - lip;
    const approachStart = -0.44, departureEnd = 0.18;
    if (edgeDistance <= approachStart || edgeDistance >= departureEnd
        || desiredPitch >= -0.15 || Math.abs(facingX) >= 0.04) return;

    // A transverse ski can drop its whole tip over the lip at once. Let the
    // nose lead slightly so it regains its saved pitch along the ledge.
    const sideways = 1 - MathUtils.smoothstep(Math.abs(facingX), 0.01, 0.04);
    const noseDown = MathUtils.smoothstep(-desiredPitch, 0.15, 0.3);
    const overhang = MathUtils.smoothstep(lipClearance - bindingY - tipReach * Math.sin(desiredPitch), 0.03, 0.25);
    const approach = MathUtils.smoothstep(edgeDistance, approachStart, -0.2);
    const departure = 1 - MathUtils.smoothstep(edgeDistance, 0.045, departureEnd);
    const yaw = ski.rotation.y;
    const turn = -Math.sign(yaw) * MathUtils.degToRad(10) * approach * departure * sideways * noseDown * overhang * blend;
    if (!turn) return;

    // Stay within the clearance needed by the original fit, and only pitch
    // downward. The final pass still checks every mesh against the snow.
    const ceiling = liftAt(fittedPitch, facingX, facingZ, true);
    const yawFraction = lastClearFraction(amount => {
      const angle = yaw + turn * amount;
      return ceiling - liftAt(fittedPitch, Math.cos(angle), Math.sin(angle), true);
    });
    const releaseYaw = yaw + turn * yawFraction;
    const xDirection = Math.cos(releaseYaw), zDirection = Math.sin(releaseYaw);
    const releasePitch = Math.min(fittedPitch, desiredPitch);
    const pitchFraction = lastClearFraction(amount =>
      ceiling - liftAt(MathUtils.lerp(fittedPitch, releasePitch, amount), xDirection, zDirection, true));
    const pitch = MathUtils.lerp(fittedPitch, releasePitch, pitchFraction);

    // Recover the saved yaw as the blade clears the ledge. Keep the newly
    // fitted pitch and limit the turn to the clearance it already needs.
    const recoveryBlend = MathUtils.smoothstep(edgeDistance, -sideReach, departureEnd);
    const targetYaw = MathUtils.lerp(releaseYaw, yaw, recoveryBlend);
    const releaseCeiling = liftAt(pitch, xDirection, zDirection, true);
    const recoveryFraction = lastClearFraction(amount => {
      const angle = MathUtils.lerp(releaseYaw, targetYaw, amount);
      return releaseCeiling - liftAt(pitch, Math.cos(angle), Math.sin(angle), true);
    });
    ski.rotation.y = MathUtils.lerp(releaseYaw, targetYaw, recoveryFraction);
    ski.rotation.z = pitch;
  };
}

// Let the torso turn about the hip when the helmet would otherwise pull the
// whole torso up during a head-first rebound.
export function createBodyContact(torso, head) {
  const headVertices = localVertices(head);
  const torsoVertices = localVertices(torso);
  const headPoints = headVertices.map(() => new Vector3());
  const torsoPoints = torsoVertices.map(() => new Vector3());

  return (origin, track, blend) => {
    const margin = clearanceAt(blend);
    const hipX = origin.x + torso.position.x;
    const hipY = origin.y + torso.position.y;
    const x = head.position.x - torso.position.x;
    const y = head.position.y - torso.position.y;
    const reach = Math.hypot(x, y);
    if (!reach) return 0;
    head.updateMatrix();
    for (const [index, point] of headVertices.entries()) {
      headPoints[index].copy(point).applyMatrix4(head.matrix).sub(torso.position);
    }
    const helmetLift = (dx, dy) => {
      let rise = -Infinity;
      for (const point of headPoints) {
        rise = Math.max(rise, track.topAt(hipX + point.x + dx) + margin - (hipY + point.y + dy));
      }
      return rise;
    };
    const headLift = helmetLift(0, 0);
    if (headLift <= 0) return 0;
    torso.updateMatrix();
    for (const [index, point] of torsoVertices.entries()) {
      torsoPoints[index].copy(point).applyMatrix4(torso.matrix).sub(torso.position);
    }
    const torsoLift = (c, s) => {
      let rise = 0;
      for (const point of torsoPoints) {
        rise = Math.max(rise, track.topAt(hipX + c * point.x - s * point.y) + margin
          - (hipY + s * point.x + c * point.y));
      }
      return rise;
    };
    const extra = headLift - torsoLift(1, 0);
    if (extra <= 0) return 0;
    const slope = track.slopeAt(hipX);
    const lever = (x + slope * y) / (reach * Math.hypot(1, slope));
    // The lever tends to zero when the body points into the slope's normal.
    // That keeps the response continuous as the head crosses under the hip.
    // Give head-first falls enough range to lower the hips while the helmet
    // is still bearing the contact. The search stops at shared support.
    const limit = Math.PI / 3 * lever * MathUtils.smoothstep(extra, 0, 0.12) * blend;
    if (limit === 0) return 0;
    // Stop when the torso takes the load, before any further bend would
    // pull the helmet back up off the snow.
    return limit * lastClearFraction(amount => {
      const angle = amount * limit;
      const c = Math.cos(angle), s = Math.sin(angle);
      const rise = helmetLift(c * x - s * y - x, s * x + c * y - y);
      return rise - torsoLift(c, s);
    });
  };
}

function meshEdges(geometry) {
  const { index } = geometry;
  const edges = new Map();
  const vertexCount = geometry.getAttribute('position').count;
  const count = index?.count ?? vertexCount;
  for (let triangle = 0; triangle < count; triangle += 3) {
    for (let corner = 0; corner < 3; corner++) {
      const start = triangle + corner;
      const end = triangle + (corner + 1) % 3;
      const a = index?.getX(start) ?? start;
      const b = index?.getX(end) ?? end;
      edges.set(Math.min(a, b) * vertexCount + Math.max(a, b), [a, b]);
    }
  }
  return [...edges.values()];
}

// Each mesh belongs to one rigid support or to two articulated endpoints.
// A cylinder's local Y runs from -0.5 at the first joint to +0.5 at the second.
export function createSnowClearance(root, supports, segments) {
  const edgesByGeometry = new Map();
  const capturePart = (mesh, from, to = from) => {
    const positions = mesh.geometry.getAttribute('position');
    let edges = edgesByGeometry.get(mesh.geometry);
    if (!edges) {
      edges = meshEdges(mesh.geometry);
      edgesByGeometry.set(mesh.geometry, edges);
    }
    return {
      mesh, from, to, positions, edges, points: Array.from({ length: positions.count }, () => new Vector3()),
    };
  };
  const rigidParts = supports.flatMap((objects, support) => {
    const parts = [];
    for (const object of objects) {
      object.traverse(mesh => {
        if (mesh.isMesh) parts.push(capturePart(mesh, support));
      });
    }
    return parts;
  });
  const parts = [...rigidParts, ...segments.map(({ mesh, from, to }) => capturePart(mesh, from, to))];
  const lift = new Float64Array(supports.length);
  const crossings = [];

  function addCrossings(part, track, sections, jointBlend, clearance) {
    const { points, edges, from, to, positions } = part;
    for (const [first, second] of edges) {
      const a = points[first], b = points[second];
      const firstWeight = positions.getY(first) + 0.5;
      const secondWeight = positions.getY(second) + 0.5;
      // Between track knots, both the edge and the snow height are linear.
      // At the lip use the higher, inrun height for both sides of the edge.
      forEachTrackKnot(a.x, b.x, sections, (x, alpha) => {
        const deficit = track.topAt(x) + clearance - (a.y + (b.y - a.y) * alpha);
        if (deficit <= 0) return;
        if (from === to || !jointBlend) lift[from] = Math.max(lift[from], deficit);
        else crossings.push([from, to, firstWeight + (secondWeight - firstWeight) * alpha, deficit]);
      });
    }
  }

  return (track, jointBlend) => {
    if (!track) return;
    const clearance = clearanceAt(jointBlend);
    lift.fill(0);
    crossings.length = 0;
    root.updateMatrixWorld(true);
    const sections = [track.inrun, track.landing];
    for (const part of parts) {
      const { mesh, from, to, positions, points } = part;
      let minX = Infinity, maxX = -Infinity;
      for (let index = 0; index < points.length; index++) {
        const point = points[index].fromBufferAttribute(positions, index).applyMatrix4(mesh.matrixWorld);
        const support = jointBlend && positions.getY(index) > 0 ? to : from;
        lift[support] = Math.max(lift[support], track.topAt(point.x) + clearance - point.y);
        minX = Math.min(minX, point.x);
        maxX = Math.max(maxX, point.x);
      }
      // Skip interior edges when the entire mesh fits within one planar strip.
      const lip = track.inrun.max;
      const section = minX <= lip ? track.inrun : track.landing;
      const strips = section.segments / (section.max - section.min);
      if (minX <= lip && maxX > lip
          || Math.floor((minX - section.min) * strips) !== Math.floor((maxX - section.min) * strips)) {
        addCrossings(part, track, sections, jointBlend, clearance);
      }
    }
    const uniform = crossings.reduce((highest, [, , , deficit]) => Math.max(highest, deficit), Math.max(...lift));
    for (const [from, to, weight, deficit] of crossings) {
      const fromWeight = 1 - weight;
      const remaining = deficit - fromWeight * lift[from] - weight * lift[to];
      if (remaining <= 0) continue;
      // Share the deficit smoothly near the midpoint. Forcing a small
      // remainder onto a distant joint can magnify it into a visible jump.
      const toShare = MathUtils.smoothstep(weight, 0.45, 0.55);
      if (toShare > 0) lift[to] += remaining * toShare / weight;
      if (toShare < 1) lift[from] += remaining * (1 - toShare) / fromWeight;
    }

    if (!jointBlend) {
      root.position.y += uniform;
      return;
    }
    const at = index => uniform + (lift[index] - uniform) * jointBlend;
    for (const [index, objects] of supports.entries()) {
      for (const object of objects) object.position.y += at(index);
    }
    for (const { mesh, from, to } of segments) {
      const start = at(from);
      const end = at(to);
      // Join the corrected endpoints without moving the attached boot or shoulder.
      // This affine transform preserves the mesh's sections and remains linear along each edge.
      mesh.matrix.elements[5] += end - start;
      mesh.matrix.elements[13] += (start + end) / 2;
      mesh.matrixWorldNeedsUpdate = true;
    }
  };
}
