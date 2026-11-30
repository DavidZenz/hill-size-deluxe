import * as THREE from 'three';
import { setCameraProjection, setCameraTargets } from './jump-camera.mjs';

const { MathUtils } = THREE;
const clamp = MathUtils.clamp;
const skierBodyLayer = 1;
const colors = {
  sky: 0xa6c0ce, snow: 0xd3e4e9, track: 0xebf6f8, rail: 0x244255, blue: 0x2f788a,
  pine: 0x244846, pineSnow: 0xadc5cb, accent: 0xf3a733, red: 0xb54640,
};

function randomFrom(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x1_0000_0000;
  };
}

function mesh(geometry, material, group, x = 0, y = 0, z = 0) {
  const obj = new THREE.Mesh(geometry, material);
  obj.position.set(x, y, z);
  group.add(obj);
  return obj;
}

function box(group, material, x, y, z, length, height, width) {
  return mesh(new THREE.BoxGeometry(length, height, width), material, group, x, y, z);
}

function surface(group, material, [xmin, xmax, zmin, zmax], [nx, nz], heightAt, colorAt) {
  const positions = [];
  const indices = [];
  const tint = [];
  for (let i = 0; i <= nx; i++) {
    const x = MathUtils.lerp(xmin, xmax, i / nx);
    for (let j = 0; j <= nz; j++) {
      const z = MathUtils.lerp(zmin, zmax, j / nz);
      const y = heightAt(x, z);
      positions.push(x, y, z);
      if (colorAt) tint.push(...colorAt(x, y, z));
      if (i < nx && j < nz) {
        const a = i * (nz + 1) + j;
        const b = a + nz + 1;
        indices.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  if (colorAt) geometry.setAttribute('color', new THREE.Float32BufferAttribute(tint, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return mesh(geometry, material, group);
}

const snowMaterial = new THREE.MeshStandardMaterial({ color: colors.snow, roughness: 0.94, vertexColors: true });
const trackMaterial = new THREE.MeshStandardMaterial({ color: colors.track, roughness: 0.8 });
const railMaterial = new THREE.MeshStandardMaterial({ color: colors.rail, roughness: 0.72 });
const blueMaterial = new THREE.MeshStandardMaterial({ color: colors.blue, roughness: 0.67 });
const redMaterial = new THREE.MeshStandardMaterial({ color: colors.red, roughness: 0.8 });
const amberMaterial = new THREE.MeshStandardMaterial({ color: colors.accent, roughness: 0.7 });
const outfit = new THREE.MeshStandardMaterial({ color: 0x0c293d, roughness: 0.58 });
const bib = new THREE.MeshStandardMaterial({ color: 0x28bdbe, roughness: 0.66 });
const helmet = new THREE.MeshStandardMaterial({ color: 0xeafaff, roughness: 0.36 });
const visor = new THREE.MeshStandardMaterial({ color: 0x182d3b, roughness: 0.3 });
const backdrop = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
const trunkMaterial = new THREE.MeshStandardMaterial({ color: 0x594b41, roughness: 1 });
const foliage = new THREE.MeshStandardMaterial({ color: colors.pine, roughness: 1 });
const cap = new THREE.MeshStandardMaterial({ color: colors.pineSnow, roughness: 1 });

function createMountainRange(group, random, hill) {
  const snowLine = new THREE.Color('#dcebf1');
  const rock = new THREE.Color('#778fa4');
  const peaks = Array.from({ length: 13 }, (_, index) => ({
    x: index * 94 - 430 + random() * 55,
    ridge: -220 - random() * 260,
    height: 102 + random() * 156,
    spread: 47 + random() * 74,
  }));
  const base = hill.geometry.landingHeight(hill.finishX) - 82;
  surface(group, backdrop, [-520, 800, -790, -135], [112, 43], (x, z) => {
    let peak = 0;
    for (const p of peaks) {
      const d = Math.hypot((x - p.x) / p.spread, (z - p.ridge) / (p.spread * 0.8));
      peak = Math.max(peak, p.height * Math.max(0, 1 - d / 2.6) ** 1.45);
    }
    const texture = Math.sin(x * 0.14 + z * 0.05) * Math.cos(z * 0.079) * Math.min(10, peak * 0.1);
    return base + peak + texture;
  }, (x, y, z) => rock.clone().lerp(snowLine, clamp((y - base + 19 * Math.sin(x * 0.077 + z * 0.09)) / 175, 0, 1)).toArray());
}

function createTrees(group, random, hill, groundHeight) {
  const count = 260;
  const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.14, 0.18, 1), trunkMaterial, count);
  const branches = new THREE.InstancedMesh(new THREE.ConeGeometry(1.2, 3.5, 7), foliage, count * 3);
  const snowCaps = new THREE.InstancedMesh(new THREE.ConeGeometry(0.68, 1.8, 7), cap, count);
  const coord = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    const x = -45 + random() * (hill.finishX + 92);
    const farSide = i < count * 0.78;
    const z = (hill.width / 2 + (farSide ? 8 : 18) + random() * 95) * (farSide ? -1 : 1);
    const y = groundHeight(x, z);
    const scale = 0.62 + random() * 1.75;
    coord.rotation.y = random() * Math.PI * 2;
    coord.scale.set(scale, scale * 1.65, scale);
    coord.position.set(x, y + 0.85 * scale, z);
    coord.updateMatrix();
    trunks.setMatrixAt(i, coord.matrix);
    for (let tier = 0; tier < 3; tier++) {
      const tierScale = scale * (1 - tier * 0.18);
      coord.scale.set(tierScale, tierScale, tierScale);
      coord.position.y = y + (2 + tier * 0.98) * scale;
      coord.updateMatrix();
      branches.setMatrixAt(i * 3 + tier, coord.matrix);
    }
    coord.scale.setScalar(scale);
    coord.position.y = y + 4.19 * scale;
    coord.updateMatrix();
    snowCaps.setMatrixAt(i, coord.matrix);
  }
  group.add(trunks, branches, snowCaps);
}

function trackSection(min, max, segments, height) {
  const heights = Float32Array.from({ length: segments + 1 }, (_, index) =>
    height(MathUtils.lerp(min, max, index / segments)));
  return {
    min, max, segments, height,
    topAt(x) {
      const position = clamp((x - min) * segments / (max - min), 0, segments);
      const index = Math.min(segments - 1, Math.floor(position));
      return MathUtils.lerp(heights[index], heights[index + 1], position - index);
    },
  };
}

export function createSnowTrack(hill) {
  const { takeoffX, inrunHeight, landingHeight } = hill.geometry;
  const inrun = trackSection(-2, takeoffX, 153, x => inrunHeight(x) + 0.13);
  const landing = trackSection(takeoffX, hill.finishX, 270, x => landingHeight(x) + 0.125);
  return { inrun, landing, topAt: x => (x <= takeoffX ? inrun : landing).topAt(x) };
}

function createCourse(group, hill, track) {
  const random = randomFrom(hill.environmentSeed);
  const { geometry, width, finishX, kPointX } = hill;
  const { takeoffX, inrunHeight, landingHeight } = geometry;
  const halfWidth = width / 2;
  const lipDifference = inrunHeight(takeoffX) - landingHeight(takeoffX);
  const landscape = (x, z) => {
    const edge = Math.max(0, Math.abs(z) - halfWidth);
    const rough = clamp(edge / 24, 0, 1);
    const altitude = x >= takeoffX ? landingHeight(x) : inrunHeight(x) - lipDifference - 13 * (1 - x / takeoffX);
    const snowbanks = Math.sin(x * 0.064 + z * 0.058) * 2.2 + Math.cos(z * 0.11 - x * 0.034) * 3.5;
    return altitude + rough * snowbanks + 0.07 * edge;
  };
  surface(group, snowMaterial, [-53, finishX + 68, -158, 122], [148, 45], landscape, (x, y, z) => {
    const tone = 0.89 + 0.1 * Math.sin(x * 0.036 + z * 0.094) + 0.022 * Math.cos(y * 0.53);
    return [tone * 0.94, tone * 0.975, tone];
  });
  createMountainRange(group, random, hill);
  createTrees(group, random, hill, landscape);

  surface(group, trackMaterial, [track.inrun.min, track.inrun.max, -2.6, 2.6], [track.inrun.segments, 2], track.inrun.height);
  surface(group, trackMaterial, [track.landing.min, track.landing.max, -halfWidth, halfWidth], [track.landing.segments, 6], track.landing.height);
  for (const offset of [-0.54, 0.54]) {
    surface(group, blueMaterial, [-2, takeoffX, offset - 0.055, offset + 0.055], [150, 1], x => inrunHeight(x) + 0.155);
  }
  for (const edge of [-2.7, 2.7]) {
    surface(group, railMaterial, [-2, takeoffX, edge - 0.12, edge + 0.12], [130, 1], x => inrunHeight(x) + 0.29);
    for (let x = 1; x < takeoffX; x += 4.4) {
      const elevation = inrunHeight(x);
      box(group, railMaterial, x, elevation + 0.37, edge, 0.105, 0.72, 0.12);
      const base = landscape(x, edge) - 0.25;
      box(group, railMaterial, x, (elevation + base) / 2, edge, 0.32, elevation - base, 0.28);
      box(group, blueMaterial, x, elevation - 0.28, 0, 0.38, 0.35, 5.5);
    }
  }
  const gateY = inrunHeight(geometry.startX);
  box(group, railMaterial, 1.2, gateY + 1.8, -4.25, 6, 4.7, 2.9);
  box(group, blueMaterial, 1.2, gateY + 4.3, -4.25, 6.6, 0.25, 3.4);
  box(group, amberMaterial, takeoffX - 0.15, inrunHeight(takeoffX) + 0.17, 0, 0.32, 0.08, 5.25);
  for (const z of [-halfWidth, halfWidth]) {
    box(group, redMaterial, kPointX, landingHeight(kPointX) + 1.0, z, 0.17, 2, 0.17);
    for (let x = takeoffX + 8; x < finishX - 24; x += 11) {
      box(group, blueMaterial, x, landingHeight(x) + 0.51, z, 0.087, 0.9, 0.092);
    }
  }
  surface(group, redMaterial, [kPointX - 0.19, kPointX + 0.19, -halfWidth, halfWidth], [2, 4], x => landingHeight(x) + 0.15);
}

export function createSkier(scene) {
  const root = new THREE.Group();
  scene.add(root);
  const skis = [-0.22, 0.22].map((side, index) => {
    const ski = new THREE.Group();
    ski.name = index === 0 ? 'left-ski' : 'right-ski';
    ski.position.z = side;
    root.add(ski);
    box(ski, blueMaterial, 0.35, 0.01, 0, 2.55, 0.045, 0.12);
    const tip = box(ski, bib, 1.59, 0.047, 0, 0.16, 0.04, 0.12);
    tip.rotation.z = 0.34;
    box(ski, outfit, 0, 0.11, 0, 0.38, 0.19, 0.17);
    return ski;
  });
  const upper = new THREE.Group();
  upper.name = 'upper-body';
  root.add(upper);
  const torso = mesh(new THREE.CapsuleGeometry(0.235, 0.51, 4, 9), bib, upper, 0, 0.32, 0);
  torso.scale.z = 1.13;
  const head = mesh(new THREE.SphereGeometry(0.19, 12, 8), helmet, upper, 0.035, 0.78, 0);
  head.scale.set(1, 0.98, 0.9);
  const mask = mesh(new THREE.SphereGeometry(0.152, 10, 7), visor, upper, 0.145, 0.77, 0);
  mask.scale.set(0.44, 0.66, 0.96);
  const arms = [-0.31, 0.31].map(z => mesh(new THREE.CapsuleGeometry(0.084, 0.40, 4, 8), outfit, upper, -0.07, 0.18, z));
  const legGeometry = new THREE.CylinderGeometry(0.102, 0.085, 1, 8);
  const legs = [-0.19, 0.19].map(() => [mesh(legGeometry, outfit, root), mesh(legGeometry, outfit, root)]);
  for (const part of [torso, head, mask, ...arms, ...legs.flat()]) part.layers.set(skierBodyLayer);
  const points = Array.from({ length: 3 }, () => new THREE.Vector3());
  const up = new THREE.Vector3(0, 1, 0);
  const direction = new THREE.Vector3();
  const boot = new THREE.Vector3();
  const vertex = new THREE.Vector3();
  const triangle = Array.from({ length: 3 }, () => new THREE.Vector3());
  const renderedParts = [];
  root.traverse(part => {
    if (part.isMesh) renderedParts.push(part);
  });

  function segment(object, from, to) {
    direction.subVectors(to, from);
    object.position.copy(from).addScaledVector(direction, 0.5);
    object.scale.y = direction.length();
    object.quaternion.setFromUnitVectors(up, direction.normalize());
  }

  function lowestLipCrossing(part, vertices, lipX) {
    const indices = part.geometry.index;
    let lowest = Infinity;
    for (let start = 0; start < (indices?.count ?? vertices.count); start += 3) {
      for (let corner = 0; corner < 3; corner++) {
        const index = indices ? indices.getX(start + corner) : start + corner;
        triangle[corner].fromBufferAttribute(vertices, index).applyMatrix4(part.matrixWorld);
      }
      for (let corner = 0; corner < 3; corner++) {
        const a = triangle[corner];
        const b = triangle[(corner + 1) % 3];
        if ((a.x <= lipX) === (b.x <= lipX)) continue;
        const fraction = (lipX - a.x) / (b.x - a.x);
        lowest = Math.min(lowest, MathUtils.lerp(a.y, b.y, fraction));
      }
    }
    return lowest;
  }

  function clearSnow(track) {
    root.updateMatrixWorld(true);
    const clearance = 0.04;
    const lipX = track.inrun.max;
    const lipHeight = track.topAt(lipX);
    let lift = 0;
    for (const part of renderedParts) {
      const vertices = part.geometry.getAttribute('position');
      let minX = Infinity;
      let maxX = -Infinity;
      for (let index = 0; index < vertices.count; index++) {
        vertex.fromBufferAttribute(vertices, index).applyMatrix4(part.matrixWorld);
        // Allow for the painted stripe and the snow between the ski vertices.
        lift = Math.max(lift, track.topAt(vertex.x) + clearance - vertex.y);
        minX = Math.min(minX, vertex.x);
        maxX = Math.max(maxX, vertex.x);
      }
      // A face can cross the drop at the lip even when all its vertices clear the track.
      if (minX <= lipX && maxX > lipX) {
        lift = Math.max(lift, lipHeight + clearance - lowestLipCrossing(part, vertices, lipX));
      }
    }
    root.position.y += lift;
  }

  return (state, previous, alpha, track, eyes) => {
    const motion = state.motion;
    const prior = previous.motion;
    const { animation, phase } = state;
    const previousAnimation = previous.animation;
    const lerp = (from, to) => MathUtils.lerp(from, to, alpha);
    const crashed = animation.impact?.fallType > 0;
    const impactTime = lerp(previousAnimation.impact?.fallType ? previousAnimation.elapsed : 0, animation.elapsed);
    const crashBlend = crashed ? (phase === 11 ? clamp(impactTime / 0.12, 0, 1) : 1) : 0;
    const flight = motion.airborne && !crashed;
    const landing = phase >= 8 && !flight;
    const crouch = phase === 2 || phase === 3;
    root.position.set(lerp(prior.x, motion.x), lerp(prior.height, motion.height) + 0.15, 0);
    root.rotation.z = flight ? clamp(-motion.velocityDown / Math.max(1, motion.velocityX) * 0.4, -0.48, 0.30) : 0;
    upper.position.set(crouch ? -0.25 : flight ? -0.08 : 0, crouch ? 0.65 : flight ? 0.49 : landing ? 0.73 : 0.94, 0);
    upper.rotation.z = crouch ? -1.12 : flight ? -1.14 + state.pose * 0.56 : landing ? -0.48 : -0.13;
    if (crashed) {
      const priorTorso = previousAnimation.torso?.pitch ?? previousAnimation.posture.torso;
      const torso = lerp(priorTorso, animation.torso.pitch);
      upper.rotation.z = MathUtils.lerp(upper.rotation.z, torso - Math.PI / 2, crashBlend);
    }
    for (const [index, ski] of skis.entries()) {
      const pitchField = index ? 'secondSurfaceAngle' : 'firstSurfaceAngle';
      const yawField = index ? 'secondYaw' : 'yaw';
      const pitch = lerp(previousAnimation[pitchField], animation[pitchField]);
      const yaw = lerp(previousAnimation[yawField], animation[yawField]);
      const side = index === 0 ? -1 : 1;
      ski.rotation.z = pitch - root.rotation.z;
      ski.rotation.y = side * (flight ? clamp(Math.abs(yaw), 0.1, 0.43) : yaw * crashBlend);
      ski.position.set(landing && state.landingSide === index + 1 ? -0.23 : 0, 0, side * 0.22);
      arms[index].rotation.z = crouch ? 0.37 : flight ? 0.2 : -0.26;
      arms[index].rotation.x = side * (flight ? 0.44 : landing ? 0.30 : 0.12);
      boot.set(0, 0.14, 0).applyQuaternion(ski.quaternion);
      points[0].copy(ski.position).add(boot);
      points[1].set(crouch ? 0.14 : flight ? -0.35 : 0.22, upper.position.y * 0.47, ski.position.z);
      points[2].set(upper.position.x, upper.position.y, side * 0.15);
      if (crashed) {
        const bendField = index === 0 ? 'firstBend' : 'secondBend';
        const extensionField = index === 0 ? 'animationParameter' : 'secondExtension';
        const previousBends = previousAnimation.bends ?? previousAnimation.posture;
        const bend = lerp(previousBends[bendField], animation.bends[bendField]);
        const reach = 0.8 * lerp(previousAnimation[extensionField], animation[extensionField]);
        const { x, y } = points[2];
        direction.set(x - Math.cos(bend) * reach, y - Math.sin(bend) * reach, ski.position.z);
        points[0].lerp(direction, crashBlend);
        ski.position.copy(points[0]).sub(boot);
        direction.lerpVectors(points[0], points[2], 0.5);
        direction.x += 0.16 * Math.sin(bend);
        direction.y -= 0.16 * Math.cos(bend);
        points[1].lerp(direction, crashBlend);
      }
      segment(legs[index][0], points[0], points[1]);
      segment(legs[index][1], points[1], points[2]);
    }
    clearSnow(track);
    if (eyes) upper.localToWorld(eyes.set(0.15, 0.77, 0));
  };
}

export function createSlopeView(container) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.8));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.17;
  renderer.domElement.setAttribute('aria-label', 'Three-dimensional ski jump');
  container.append(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(colors.sky);
  scene.fog = new THREE.FogExp2(colors.sky, 0.0026);
  scene.add(new THREE.HemisphereLight(0xd8eaff, 0x82939a, 2.45));
  const sunshine = new THREE.DirectionalLight(0xfff0d9, 2.65);
  sunshine.position.set(35, 115, -45);
  scene.add(sunshine);
  const camera = new THREE.PerspectiveCamera(45, 1, 0.36, 2000);
  camera.layers.enable(skierBodyLayer);
  const placeSkier = createSkier(scene);
  const eyes = new THREE.Vector3();
  const target = new THREE.Vector3();
  const nextCamera = new THREE.Vector3();
  const nextTarget = new THREE.Vector3();
  let world;
  let course;
  let track;
  let resetCamera = true;
  let previousMode;
  function setHill(hill) {
    if (course === hill) return;
    if (world) {
      scene.remove(world);
      world.traverse(object => {
        if (object.isMesh) object.geometry.dispose();
        if (object.isInstancedMesh) object.dispose();
      });
    }
    world = new THREE.Group();
    course = hill;
    track = createSnowTrack(hill);
    createCourse(world, hill, track);
    scene.add(world);
    resetCamera = true;
  }
  function resized() {
    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    camera.aspect = width / height;
    setCameraProjection(camera, previousMode);
    renderer.setSize(width, height, false);
  }
  const observer = new ResizeObserver(resized);
  observer.observe(container);
  resized();

  function render(run, alpha, mode, delta) {
    const firstPerson = mode === 'first-person';
    const changedMode = mode !== previousMode;
    placeSkier(run.state, run.previous, alpha, track, firstPerson ? eyes : undefined);
    setCameraTargets(mode, run, course.geometry, track, eyes, alpha, nextCamera, nextTarget);
    if (changedMode) {
      if (firstPerson) camera.layers.disable(skierBodyLayer);
      else camera.layers.enable(skierBodyLayer);
      setCameraProjection(camera, mode);
    }
    const blend = resetCamera || changedMode || firstPerson || mode === 'classic' ? 1 : 1 - Math.exp(-delta * 5.4);
    camera.position.lerp(nextCamera, blend);
    target.lerp(nextTarget, blend);
    resetCamera = false;
    previousMode = mode;
    camera.lookAt(target);
    renderer.render(scene, camera);
  }

  return { setHill, render, setLoop: callback => renderer.setAnimationLoop(callback) };
}
