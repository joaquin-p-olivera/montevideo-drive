// Fixed Solano López workload. Reuse game geometry and animation but keep
// materials portable and derive every pose from the benchmark clock.
import * as THREE from 'three';
import { buildTrees } from '../props.js';
import { treeTextures } from '../tree-textures.js';
import { buildCarModel } from '../carmodels.js';
import { CAR_COLORS } from '../cars.js';
import { Ground } from '../data.js';
import { roadSampler, wheelPose } from '../wheel-contact.js';
import { Pedestrians } from '../pedestrians.js';

function corridor([x, y]) {
  // Approximate signed distance to the avenue in east/north metres.
  return y > -20 && y < 430 && Math.abs(0.805 * x + 0.593 * y - 43) < 60;
}

function vegetation(scene, props, detail) {
  // The two S12 grove batches are indexed in survey order. Retain only
  // distant instances there, so no tree is drawn at two levels of detail.
  const near = props.trees
    .filter(corridor)
    .map(([x, y, z, h, r, kind]) => [x, y, z, h, Math.min(4.6, r, 0.5 * h), kind, Math.min(3.4, 0.48 * h)]);
  const m = new THREE.Matrix4();
  for (const key of ['trunks', 'crowns']) {
    const mesh = scene.getObjectByName(key);
    let count = 0;
    props.trees.forEach((tree, i) => {
      if (corridor(tree)) return;
      mesh.getMatrixAt(i, m);
      mesh.setMatrixAt(count++, m);
    });
    mesh.count = count;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.boundingSphere = null;
  }
  for (const batch of buildTrees(near, props.species, detail, 'summer')) {
    if (!batch.userData.instanceLOD.near) {
      batch.geometry.dispose();
      batch.dispose();
      continue;
    }
    // Remove production GLSL wind hooks in both the colour and depth passes.
    const original = batch.material;
    batch.material = original.clone();
    original.dispose();
    batch.customDepthMaterial?.dispose();
    batch.customDepthMaterial = undefined;
    scene.add(batch);
  }
}

function fleet(scene, ground, model, count, moving) {
  const batches = [];
  const prefix = moving ? 'traffic' : 'parked';
  for (const [part, geometry] of Object.entries(model)) {
    if (part === 'contact') continue;
    const glass = part === 'glass';
    const material = new THREE.MeshStandardMaterial({
      vertexColors: !!geometry.attributes.color,
      color: glass ? 0x324659 : 0xffffff,
      roughness: glass ? 0.18 : part === 'paint' ? 0.36 : 0.75,
    });
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    mesh.name = prefix + '-' + part;
    if (moving) {
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    }
    batches.push(mesh);
    scene.add(mesh);
  }
  const m = new THREE.Matrix4(),
    rotation = new THREE.Euler();
  return (i, x, y, heading) => {
    const { z, pitch, roll } = wheelPose(ground, x, y, heading, model.axles);
    m.makeRotationFromEuler(rotation.set(roll, heading, pitch, 'YZX')).setPosition(x, z + 0.01, -y);
    for (const mesh of batches) {
      mesh.setMatrixAt(i, m);
      if (i === count - 1) mesh.instanceMatrix.needsUpdate = true;
    }
  };
}

function vehicles(scene, city, props) {
  const ground = new Ground(city);
  ground.roadAt = roadSampler(city.arrays);
  const parked = props.cars.filter(corridor);
  const park = fleet(scene, ground, buildCarModel('sedan', false), parked.length, false);
  const colour = new THREE.Color();
  const paint = scene.getObjectByName('parked-paint');
  parked.forEach(([x, y, , heading, id], i) => {
    park(i, x, y, heading);
    paint.setColorAt(i, colour.set(CAR_COLORS[id % CAR_COLORS.length]));
  });

  // Solano is monotone in northing, but segment orientations vary.
  const path = props.network
    .filter((e) => e.name?.includes('SOLANO'))
    .flatMap((e) => e.pts)
    .sort((a, b) => a[1] - b[1])
    .filter((p, i, pts) => !i || p[1] !== pts[i - 1][1]);
  const route = new THREE.CatmullRomCurve3(path.map((p) => new THREE.Vector3(...p)));
  const length = route.getLength();
  const drive = fleet(scene, ground, buildCarModel('hatch', true), 12, true);
  const body = scene.getObjectByName('traffic-paint');
  for (let i = 0; i < 12; ++i) body.setColorAt(i, colour.set(CAR_COLORS[i % CAR_COLORS.length]));
  const position = new THREE.Vector3(),
    tangent = new THREE.Vector3();
  return (t) => {
    // Six cars per direction, 8 m/s over the 30 s run without wrapping.
    for (let i = 0; i < 12; ++i) {
      const dir = i < 6 ? 1 : -1;
      const s = (dir > 0 ? 125 + i * 52 : 306 + (i - 6) * 65) + dir * 8 * t;
      const u = s / length;
      route.getPointAt(u, position);
      route.getTangentAt(u, tangent);
      const heading = Math.atan2(dir * tangent.y, dir * tangent.x);
      drive(i, position.x + 1.24 * Math.sin(heading), position.y - 1.24 * Math.cos(heading), heading);
    }
  };
}

// The game colours the head and hair via onBeforeCompile. Draw those
// triangles separately with the same torso transform and native instance tints.
function splitTorso(scene, torso) {
  const source = torso.geometry;
  const { position, normal, bodyPart, skinTint, hairTint } = source.attributes;
  torso.material.dispose();
  [torso.instanceColor, skinTint, hairTint].forEach((tint, part) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', position);
    g.setAttribute('normal', normal);
    g.setIndex(Array.from(source.index.array).filter((i) => bodyPart.getX(i) === part));
    const material = new THREE.MeshStandardMaterial({ roughness: [0.85, 0.6, 0.9][part] });
    if (!part) {
      torso.geometry = g;
      torso.material = material;
    } else {
      const mesh = new THREE.InstancedMesh(g, material, torso.count);
      mesh.instanceMatrix = torso.instanceMatrix;
      mesh.instanceColor = tint;
      mesh.frustumCulled = false;
      mesh.name = part === 1 ? 'people-head' : 'people-hair';
      scene.add(mesh);
    }
  });
  source.dispose();
}

function walkers(scene, props, camera) {
  const paths = props.walkways.filter((pts) => pts.some(corridor));
  const crowd = new Pedestrians(paths, 60, null);
  splitTorso(scene, crowd.torso);
  crowd.torso.name = 'people-torso';
  scene.add(...crowd.meshes);
  const offsets = crowd.people.map((p) => (p.dir > 0 ? p.s : 2 * p.path.lengths.at(-1) - p.s));
  return (t) => {
    crowd.people.forEach((p, i) => {
      const end = p.path.lengths.at(-1);
      const d = (offsets[i] + t * p.speed) % (2 * end);
      p.dir = d < end ? 1 : -1;
      p.s = d < end ? d : 2 * end - d;
    });
    // Zero dt leaves the sampled distance intact and bypasses random pauses.
    crowd.update(0, t, camera);
  };
}

export async function street({ scene, city, props, camera }, textures = treeTextures) {
  const detail = await textures();
  // A silent texture fallback in one run would invalidate the comparison.
  const { bark, foliage } = detail;
  if (
    !bark ||
    !bark.map ||
    !bark.normalMap ||
    !bark.roughnessMap ||
    !bark.aoMap ||
    !foliage.ash ||
    !foliage.oak ||
    !foliage.pine
  ) {
    throw Error('Faltan texturas de árboles para la prueba de Solano López.');
  }
  vegetation(scene, props, detail);
  const drive = vehicles(scene, city, props);
  const walk = walkers(scene, props, camera);
  function update(seconds) {
    const t = THREE.MathUtils.clamp(seconds, 0, 30);
    drive(t);
    walk(t);
  }
  update(0);
  return {
    update,
    dispose() {
      // The host disposes all scene geometry, materials and base colour maps.
      for (const map of [bark.normalMap, bark.roughnessMap, bark.aoMap]) map.dispose();
    },
  };
}
