import { MathUtils, Vector3 } from 'three';

// Painted lines sit above the snow. Only meshes that can reach them need
// the extra clearance, including the difference in their tessellation.
const clearanceAt = (blend, painted = false) => MathUtils.lerp(0.04, painted ? 0.028 : 0.003, blend);

function localVertices(group) {
  const points = new Map();
  for (const mesh of group.children) {
    mesh.updateMatrix();
    const positions = mesh.geometry.getAttribute('position');
    for (let index = 0; index < positions.count; index++) {
      const point = new Vector3().fromBufferAttribute(positions, index).applyMatrix4(mesh.matrix);
      points.set(point.toArray().join(','), point);
    }
  }
  return [...points.values()];
}

// Fit the rigid ski to the clearance shared by the blade and shin, and
// keep the tip near its saved height where that clearance allows it.
export function createSkiContact(ski, shin) {
  const corners = localVertices(ski);
  const tipReach = Math.max(...corners.map(point => point.x));
  const shinPositions = shin.geometry.getAttribute('position');
  const bindingRing = [];
  for (let index = 0; index < shinPositions.count; index++) {
    if (shinPositions.getY(index) > 0) bindingRing.push(new Vector3().fromBufferAttribute(shinPositions, index));
  }
  const vertex = new Vector3();

  return (origin, track, blend) => {
    const clearance = clearanceAt(blend);
    const bindingX = origin.x + ski.position.x;
    const bindingY = origin.y + ski.position.y;
    const facingX = Math.cos(ski.rotation.y);
    const facingZ = Math.sin(ski.rotation.y);
    const desiredPitch = ski.rotation.z;
    const liftAt = pitch => {
      const c = Math.cos(pitch), s = Math.sin(pitch);
      let rise = 0;
      for (const { x, y, z } of corners) {
        const px = bindingX + facingX * (c * x - s * y) + facingZ * z;
        const py = bindingY + s * x + c * y;
        rise = Math.max(rise, track.topAt(px) + clearance - py);
      }
      return rise;
    };
    const desiredLift = liftAt(desiredPitch);
    let shinLift = 0;
    for (const point of bindingRing) {
      vertex.copy(point).applyMatrix4(shin.matrix).add(origin);
      shinLift = Math.max(shinLift, track.topAt(vertex.x) + clearance - vertex.y);
    }

    if (shinLift > desiredLift + 0.002) {
      // The leg must lift the binding, but the rigid ski can keep its tip
      // closer to the original height while there is room beneath the blade.
      const tipHeight = pitch => bindingY + tipReach * Math.sin(pitch)
        - track.topAt(bindingX + tipReach * facingX * Math.cos(pitch));
      const target = Math.max(clearance, tipHeight(desiredPitch));
      const limit = Math.max(-Math.PI / 2, desiredPitch - 0.35);
      let low = 0, high = 1;
      for (let iteration = 0; iteration < 10; iteration++) {
        const middle = (low + high) / 2;
        const pitch = MathUtils.lerp(desiredPitch, limit, middle);
        if (liftAt(pitch) <= shinLift && tipHeight(pitch) + shinLift >= target) low = middle;
        else high = middle;
      }
      const shinBlend = MathUtils.smoothstep(shinLift - desiredLift, 0.002, 0.02);
      ski.rotation.z = MathUtils.lerp(desiredPitch, limit, low * blend * shinBlend);
      return;
    }

    if (desiredLift <= 0.002) return;
    const surfacePitch = Math.atan(track.slopeAt(bindingX) * facingX);
    const targetLift = Math.max(liftAt(surfacePitch), shinLift);
    if (desiredLift <= targetLift + 0.002) return;

    // Keep the closest tilt along the path toward the snow. The final clearance
    // pass still checks exact mesh edges where the slope changes or drops away.
    let low = 0, high = 1;
    for (let iteration = 0; iteration < 10; iteration++) {
      const middle = (low + high) / 2;
      const pitch = desiredPitch + (surfacePitch - desiredPitch) * middle;
      if (liftAt(pitch) > targetLift + 0.002) low = middle;
      else high = middle;
    }
    ski.rotation.z = desiredPitch + (surfacePitch - desiredPitch) * high * blend;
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
      let rise = 0;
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
    const limit = Math.PI / 5 * lever * MathUtils.smoothstep(extra, 0, 0.12) * blend;
    if (Math.abs(limit) < 0.001) return 0;
    const stillSupportedByHead = angle => {
      const c = Math.cos(angle), s = Math.sin(angle);
      const rise = helmetLift(c * x - s * y - x, s * x + c * y - y);
      return rise > 0 && rise >= torsoLift(c, s);
    };
    if (stillSupportedByHead(limit)) return limit;
    // Stop when the torso takes the load, before any further bend would
    // pull the helmet back up off the snow.
    let low = 0, high = 1;
    for (let iteration = 0; iteration < 6; iteration++) {
      const middle = (low + high) / 2;
      if (stillSupportedByHead(middle * limit)) low = middle;
      else high = middle;
    }
    return low * limit;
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
      if (a.x === b.x) continue;
      const minX = Math.min(a.x, b.x), maxX = Math.max(a.x, b.x);
      const firstWeight = positions.getY(first) + 0.5;
      const secondWeight = positions.getY(second) + 0.5;
      // Between track knots, both the edge and the snow height are linear.
      // At the lip use the higher, inrun height for both sides of the edge.
      for (const section of sections) {
        const step = (section.max - section.min) / section.segments;
        const start = Math.max(0, Math.ceil((minX - section.min) / step));
        const end = Math.min(section.segments, Math.floor((maxX - section.min) / step));
        for (let index = start; index <= end; index++) {
          const x = index === section.segments ? section.max : section.min + step * index;
          if (x <= minX || x >= maxX) continue;
          const alpha = (x - a.x) / (b.x - a.x);
          const deficit = track.topAt(x) + clearance - (a.y + (b.y - a.y) * alpha);
          if (deficit <= 0) continue;
          if (from === to || !jointBlend) lift[from] = Math.max(lift[from], deficit);
          else crossings.push([from, to, firstWeight + (secondWeight - firstWeight) * alpha, deficit]);
        }
      }
    }
  }

  return (track, jointBlend) => {
    if (!track) return;
    lift.fill(0);
    crossings.length = 0;
    root.updateMatrixWorld(true);
    const sections = [track.inrun, track.landing];
    for (const part of parts) {
      const { mesh, from, to, positions, points } = part;
      let minX = Infinity, maxX = -Infinity;
      let minZ = Infinity, maxZ = -Infinity;
      for (let index = 0; index < points.length; index++) {
        const point = points[index].fromBufferAttribute(positions, index).applyMatrix4(mesh.matrixWorld);
        minX = Math.min(minX, point.x);
        maxX = Math.max(maxX, point.x);
        minZ = Math.min(minZ, point.z);
        maxZ = Math.max(maxZ, point.z);
      }
      const clearance = clearanceAt(jointBlend, track.reachesPaint(minX, maxX, minZ, maxZ));
      for (let index = 0; index < points.length; index++) {
        const point = points[index];
        const support = jointBlend && positions.getY(index) > 0 ? to : from;
        lift[support] = Math.max(lift[support], track.topAt(point.x) + clearance - point.y);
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
      const remaining = deficit - (1 - weight) * lift[from] - weight * lift[to];
      if (remaining <= 0) continue;
      const [near, far, share] = weight > 0.5 ? [to, from, weight] : [from, to, 1 - weight];
      // Move the nearer joint first, with the safe common lift as a ceiling.
      const rise = Math.min(uniform - lift[near], remaining / share);
      lift[near] += rise;
      if (share < 1 && remaining > rise * share) lift[far] += (remaining - rise * share) / (1 - share);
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
