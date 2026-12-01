import { Vector3 } from 'three';

const clearance = 0.04;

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

  function addCrossings(part, track, sections, jointBlend) {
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
        addCrossings(part, track, sections, jointBlend);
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
