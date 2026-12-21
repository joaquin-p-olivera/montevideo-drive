import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { deinterleaveGeometry, mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CAR_TYPES, carContact } from './carmodels.js';

const playable = ['suv', 'sedan', 'hatch', 'van'];
const shapes = [...playable, 'pickup', 'wagon'];

// Original GLBs are in metres, +X forward. Reuse the fleet's shader and
// instance layout instead of inserting a separate scene graph for each car.
export function unpackCar(scene, type, player = false) {
  const t = CAR_TYPES[type],
    parts = {};
  scene.traverse((node) => {
    if (!node.isMesh) return;
    const geometry = node.geometry;
    deinterleaveGeometry(geometry);
    parts[node.name] = geometry;
  });
  const { paint, body, front, rear, glass, plate, wheel } = parts;
  for (const g of [paint, body, front, rear, glass, plate, wheel]) {
    if (!g?.index || !g.attributes.normal || !(g === plate ? g.attributes.uv : g.attributes.color))
      throw new Error('Incomplete car primitive');
  }
  if (!paint.attributes._doorjoints) throw new Error('Missing body seams');
  paint.setAttribute('doorJoints', paint.attributes._doorjoints);
  paint.deleteAttribute('_doorjoints');
  const { position: p } = wheel.attributes;
  const rubber = new THREE.Int16BufferAttribute(new Int16Array(p.count * 3), 3, true);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) / t.r,
      y = p.getY(i) / t.r;
    if (x * x + y * y > 0.48) rubber.setXYZ(i, x, y, p.getZ(i) / 0.12);
  }
  wheel.setAttribute('rubberCoord', rubber);
  body.setAttribute(
    'rubberCoord',
    new THREE.Int16BufferAttribute(new Int16Array(body.attributes.position.count * 3), 3, true)
  );
  const { axles, contact } = carContact(t);
  const model = { paint, body, front, rear, glass, plate, contact };
  // Only the street model is parked. Moving instances and the player use
  // RollingWheels with the same local geometry and steering transforms.
  if (!player) {
    const fixed = [body];
    for (const x of [-axles[0], axles[0]])
      for (const s of [-1, 1])
        fixed.push(
          wheel
            .clone()
            .rotateY(s < 0 ? Math.PI : 0)
            .translate(x, t.r, s * axles[1])
        );
    model.body = mergeGeometries(fixed);
  }
  Object.defineProperties(model, {
    axles: { value: axles },
    running: { value: { chassis: body, wheel, radius: t.r } },
  });
  return model;
}

// Static hosting may serve GLBs without transport compression. The deploy
// publishes lossless sidecars. A missing/corrupt sidecar must never hide a car.
async function readModel(base, name, version, loader) {
  const packed = globalThis.FLEET_FILES?.[name];
  if (packed && typeof DecompressionStream !== 'undefined') {
    try {
      const response = await fetch(base + '/buceo/' + packed);
      if (!response.ok) throw Error('HTTP ' + response.status);
      const bytes = response.body.pipeThrough(new DecompressionStream('gzip'));
      return await loader.parseAsync(await new Response(bytes).arrayBuffer(), '');
    } catch (error) {
      console.warn('[cars] retrying uncompressed', name, error);
    }
  }
  return loader.loadAsync(base + '/buceo/' + name + '?v=' + encodeURIComponent(version));
}

export async function loadCoachwork(base, selected, version, loader = new GLTFLoader()) {
  const models = {};
  async function load(type, level) {
    const file = type + '-' + level + '.glb';
    try {
      const gltf = await readModel(base, file, version, loader);
      models[level === 'player' ? 'player' : type] = unpackCar(gltf.scene, type, level === 'player');
    } catch (error) {
      console.warn('[cars] reverting to lower detail', file, error);
    }
  }
  const downloads = shapes.map((type) => load(type, 'street'));
  if (playable.includes(selected)) downloads.push(load(selected, 'player'));
  await Promise.all(downloads);
  return models;
}
