import { rejoin } from './impact.js';
import { socialRig } from './social.js';
// Tailor emits a translation-only bind hierarchy in simulation coordinates.
// Keep the static vehicle loader strict and build the bind matrices once here.
import {
  Bone,
  Quaternion,
  BoundingInfo,
  Matrix,
  Mesh,
  MorphTarget,
  MorphTargetManager,
  PBRMaterial,
  Skeleton,
  Vector3,
  VertexData,
  Texture,
} from '@babylonjs/core';
import { assetBytes, glbAccessors } from './asset-streams.js';

const rig = [
  'hips',
  'windbreaker',
  'head',
  'ponytail',
  ...['left', 'right'].flatMap((side) =>
    ['thigh', 'calf', 'shoe', 'sleeve', 'forearm'].map((part) => side + '-' + part)
  ),
];

export function decodeSkin(buffer) {
  const { json, read } = glbAccessors(buffer);
  const joints = json.skins[0].joints;
  if (joints.length !== rig.length) throw Error('Unexpected Buceo skeleton');
  const bones = joints.map((index, i) => {
    const node = json.nodes[index];
    const parent = joints.findIndex((k) => json.nodes[k].children?.includes(index));
    if (
      node.name !== rig[i] ||
      parent >= i ||
      (i && parent < 0) ||
      node.rotation ||
      node.matrix ||
      node.scale ||
      node.translation.length !== 3 ||
      !node.translation.every(Number.isFinite)
    )
      throw Error('Invalid bind transform');
    return { name: node.name, parent, offset: node.translation };
  });
  const p = json.meshes[0].primitives[0];
  const data = new VertexData();
  for (const [key, attr, width] of [
    ['positions', 'POSITION', 3],
    ['normals', 'NORMAL', 3],
    ['colors', 'COLOR_0', 4],
    ['matricesIndices', 'JOINTS_0', 4],
    ['matricesWeights', 'WEIGHTS_0', 4],
  ]) {
    const stream = read(p.attributes[attr]);
    if (
      stream.itemSize !== width ||
      (data.positions && stream.count * 3 !== data.positions.length) ||
      !stream.array.every(Number.isFinite)
    )
      throw Error('Invalid skin stream ' + attr);
    data[key] = attr === 'JOINTS_0' ? Float32Array.from(stream.array) : stream.array;
  }
  if (p.attributes.TEXCOORD_0 !== undefined) {
    const uv = read(p.attributes.TEXCOORD_0);
    if (
      uv.itemSize !== 2 ||
      uv.count * 3 !== data.positions.length ||
      !uv.array.every((v) => v >= 0 && v <= 1)
    )
      throw Error('Invalid outfit UVs');
    data.uvs = uv.array;
  }
  const w = data.matricesWeights;
  if (data.matricesIndices.some((j) => j < 0 || !Number.isInteger(j) || j >= bones.length))
    throw Error('Invalid joint index');
  for (let i = 0; i < w.length; i += 4) {
    if (w[i] < 0 || w[i + 1] < 0 || Math.abs(w[i] + w[i + 1] - 1) > 1e-5 || w[i + 2] || w[i + 3])
      throw Error('Invalid bone weights');
  }
  data.indices = read(p.indices).array;
  if (
    !(data.indices instanceof Uint16Array) ||
    data.indices.length % 3 ||
    data.indices.some((i) => i * 3 >= data.positions.length)
  )
    throw Error('Invalid skin faces');
  const panels = p.extras?.panels;
  if (panels) {
    let last = -1;
    for (const [start, part, tint] of panels) {
      if (
        !Number.isInteger(start) ||
        start <= last ||
        start >= data.colors.length / 4 ||
        !Number.isInteger(part) ||
        part < -1 ||
        part > 4 ||
        (part !== -1 && (tint?.length !== 3 || !tint.every((v) => v > 0 && Number.isFinite(v))))
      )
        throw Error('Invalid outfit panel');
      last = start;
    }
  }
  return { bones, data, panels, eyes: p.extras?.eyes };
}

// Build the one facial target in bind space. The bone palette still owns
// the entire head rotation. Keep the eye whites behind the closing lids.
export function eyelids(scene, mesh, { eyes, data }) {
  if (!eyes) return null;
  const closed = data.positions.slice();
  for (let i = 0; i < closed.length; i += 3) {
    const x = closed[i],
      y = closed[i + 1],
      z = Math.abs(closed[i + 2]);
    const u = (z - 0.03) / 0.019,
      v = (y - 1.673) / 0.017;
    if (x < 0.065 || Math.abs(u) >= 1 || Math.abs(v) >= 1) continue;
    const weight = Math.min(1, (1 - u * u) * 2, (1 - v * v) * 1.35);
    closed[i + 1] += weight * (1.67 + 0.002 * u * u - y);
    if (eyes.some(([a, b]) => i >= 3 * a && i < 3 * b)) closed[i] -= 0.018;
  }
  const target = new MorphTarget('blink', 0, scene);
  target.setPositions(closed);
  const manager = new MorphTargetManager(scene);
  manager.optimizeInfluencers = false;
  manager.addTarget(target);
  mesh.morphTargetManager = manager;
  let phase = 0;
  return (dt) => {
    phase = (phase + dt) % 3.87;
    const t = phase - 0.46;
    target.influence = Math.max(0, 1 - Math.abs(t) / (t < 0 ? 0.073 : 0.113));
  };
}

// The atlas is calibrated offline around sRGB 170. Load it directly without
// staging a 2048-square canvas or processing individual pixels on startup.
export async function outfitMap(scene, url) {
  const map = await new Promise((resolve, reject) => {
    const texture = new Texture(
      url,
      scene,
      false,
      false,
      Texture.TRILINEAR_SAMPLINGMODE,
      () => resolve(texture),
      (message) => reject(new Error(message))
    );
  });
  map.anisotropicFilteringLevel = 4;
  return map;
}

export async function loadPeople(scene, loadCivilian) {
  const map = await outfitMap(scene, './models/buceo/outfits.jpg');
  async function standard(key) {
    const model = decodeSkin(await assetBytes('./models/buceo/' + key + '.glb.gz', true));
    model.map = map;
    return model;
  }
  const runner = await standard('runner');
  const entries = await Promise.all(
    ['commuter', 'resident'].map(async (key) => {
      if (loadCivilian) {
        try {
          return [key, await loadCivilian(scene, key)];
        } catch (error) {
          console.warn('Using the original ' + key + ' after a civilian load error', error);
        }
      }
      return [key, await standard(key)];
    })
  );
  return { runner, ...Object.fromEntries(entries) };
}

export function skinMesh(scene, model, name) {
  const mesh = new Mesh(name, scene);
  const skeleton = new Skeleton(name, name, scene);
  for (const { name, parent, offset } of model.bones)
    new Bone(name, skeleton, skeleton.bones[parent] ?? null, Matrix.Translation(...offset));
  model.data.applyToMesh(mesh);
  mesh.skeleton = skeleton;
  mesh.numBoneInfluencers = 2;
  const fabric = new PBRMaterial(name, scene);
  if (model.map && model.data.uvs) {
    fabric.albedoTexture = model.map;
    fabric.albedoColor.scaleInPlace((255 / 170) ** 2.2);
  }
  fabric.metallic = 0;
  fabric.roughness = 0.81;
  fabric.backFaceCulling = false;
  mesh.material = fabric;
  mesh.receiveShadows = true;
  mesh.setBoundingInfo(new BoundingInfo(new Vector3(-0.95, -0.2, -0.62), new Vector3(0.95, 2.05, 0.62)));
  return mesh;
}

// Read the packed instance, not the persistent simulation id. Both sides
// of a wardrobe transition must use the same linear RGB pigments.
export function pedestrianPalette(people, i) {
  const { skinTint, hairTint } = people.torso.geometry.attributes;
  const swatch = (stream, index = i) => Array.from(stream.array.subarray(3 * index, 3 * index + 3));
  return [
    swatch(people.torso.instanceColor),
    swatch(people.legs.instanceColor, 2 * i),
    swatch(skinTint),
    swatch(hairTint),
    swatch(people.feet.instanceColor, 2 * i),
  ];
}

function wardrobeFitter(mesh, { panels, data }) {
  if (!panels) return null;
  const colors = data.colors.slice();
  mesh.setVerticesData('color', colors, true);
  return (palette) => {
    for (let k = 0; k < panels.length; k++) {
      const [start, part, tint] = panels[k];
      if (part < 0) continue;
      const end = panels[k + 1]?.[0] ?? colors.length / 4;
      // Preserve the tailoring, cheek shadows and folds in the original mesh.
      for (let c = 0; c < 3; c++) {
        const ratio = palette[part][c] / tint[c];
        for (let j = start * 4 + c; j < end * 4; j += 4) colors[j] = Math.min(1, data.colors[j] * ratio);
      }
    }
    mesh.updateVerticesData('color', colors);
  };
}

// Keep identity stable as the simulation repacks its visible actors. The
// source foot matrices already contain the phase, stops and ground height.
export function nearWalkers(scene, wardrobe) {
  const rest = wardrobe.resident.rest;
  const slots = (rest ? ['commuter'] : ['commuter', 'resident']).map((name) => {
    if (wardrobe[name].animate) {
      const { mesh, animate, move } = wardrobe[name];
      mesh.setEnabled(false);
      return {
        mesh,
        animate,
        move,
        fall: wardrobe[name].fall,
        social: socialRig(wardrobe[name], wardrobe[name].motionKey ?? name),
        id: -1,
      };
    }
    const mesh = skinMesh(scene, wardrobe[name], 'Buceo ' + name);
    mesh.setEnabled(false);
    return { mesh, id: -1, fit: wardrobeFitter(mesh, wardrobe[name]) };
  });
  const q = Quaternion.Identity();
  const hips = new Vector3();
  let encounter;
  function pose(slot, people, target, time) {
    const { i, id } = target;
    const { mesh } = slot;
    const scale = people.people[id].scale;
    const torso = people.torso.instanceMatrix.array,
      feet = people.feet.instanceMatrix.array;
    const k = i * 16;
    const yaw = Math.atan2(-torso[k + 2], torso[k]);
    const floor = Math.min(feet[2 * k + 13], feet[2 * k + 29]) - 0.073 * scale;
    mesh.position.set(torso[k + 12] + 116, floor - 15, torso[k + 14] + 188);
    mesh.rotation.y = yaw;
    mesh.scaling.setAll(scale);
    const response = people.reactions?.get(people.people[id]);
    const { turn = 0, lean = 0, startle = 0 } = response ?? {};
    if (slot.animate) {
      const idle = response?.stopped ?? target.idle;
      if (slot.move) {
        const walker = people.people[id];
        const visual = slot.fall ? rejoin(slot, walker, response?.hit, time, people.supportHeight) : walker;
        slot.move(time, visual !== walker || idle, slot.id !== id, visual, response, people.supportHeight);
      } else slot.animate(time, idle, slot.id !== id, people.people[id], response);
      slot.fall?.(time, response?.hit, people.supportHeight, people.barriers, people.impactVehicles);
      return;
    }
    const bones = mesh.skeleton.bones;
    function rotate(index, x, y, z) {
      Quaternion.FromEulerAnglesToRef(x, y, z, q);
      bones[index].setRotationQuaternion(q);
    }
    const stride =
      (feet[2 * k + 12] - feet[2 * k + 28]) * Math.cos(yaw) -
      (feet[2 * k + 14] - feet[2 * k + 30]) * Math.sin(yaw);
    const swing = stride / (0.566 * scale);
    const breath = Math.sin(2.1 * time + id);
    const height = 0.986 - 0.045 * swing * swing;
    bones[0].setPosition(hips.set(0, height, 0));
    rotate(1, 0, -0.09 * swing + 0.32 * turn, -0.03 + 0.015 * breath + lean - 0.16 * startle);
    rotate(
      2,
      0,
      turn * 0.68 + 0.09 * swing + 0.105 * Math.sin(0.82 * time + id),
      0.03 - 0.01 * breath + 0.21 * startle
    );
    for (const side of [-1, 1]) {
      const first = side === 1 ? 9 : 4;
      const lift = (feet[2 * k + (side === 1 ? 13 : 29)] - floor) / scale - 0.073;
      const forward = side * swing * 0.283;
      const drop = height - 0.09 - lift;
      const half = Math.acos(Math.min(1, Math.hypot(forward, drop) / 0.91));
      const angle = Math.atan2(forward, drop) + half;
      rotate(first, 0, 0, angle);
      rotate(first + 1, 0, 0, -2 * half);
      rotate(first + 2, 0, 0, 2 * half - angle);
      rotate(first + 3, -side * 0.11, 0, -0.14 - side * 0.39 * swing + 0.018 * breath);
      rotate(first + 4, 0, 0, 0.26 - side * 0.085 * swing + 0.34 * startle);
    }
  }
  return function select(candidates, people, time, level, replaced) {
    // Choose by proximity first. Two people sharing an outfit preference
    // must not leave one of the two available skeletons unused.
    // Within the existing 22/14 m district search, retain full rigs
    // through a crossing. Keep the same two skeletons and handoff margin.
    const radius = wardrobe.showcase ? (level === 2 ? 20 : 12) : level === 2 ? 12 : 8;
    if (rest) {
      const distance = scene.activeCamera?.globalPosition.subtract(rest.root.position).length() ?? 0;
      rest.root.setEnabled(level > 0 && distance < 40);
      if (rest.root.isEnabled()) rest.sample(time, distance);
    }
    const selected = [];
    const struck = (c) => people.reactions?.get(people.people[c.id])?.hit;
    if (candidates.some(struck))
      candidates = [...candidates].sort((a, b) => Number(!!struck(b)) - Number(!!struck(a)));
    if (level > 0) {
      for (const candidate of candidates) {
        const retained = slots.some((slot) => slot.id === candidate.id);
        if (candidate.d > (radius + (retained ? 2 : 0)) ** 2) continue;
        selected.push(candidate);
        if (selected.length === slots.length) break;
      }
    }
    // Keep continuing walkers in the same clothes through distance swaps
    // and instance repacking. Only new arrivals can take an empty slot.
    for (const slot of slots) {
      if (!selected.some((c) => c.id === slot.id)) slot.id = -1;
    }
    for (const target of selected) {
      const preferred = slots.length === 1 ? slots[0] : slots[(target.id ^ (target.id >>> 3)) & 1];
      const slot =
        slots.find((s) => s.id === target.id) ?? (preferred.id < 0 ? preferred : slots.find((s) => s.id < 0));
      if (slot.id !== target.id && people.torso.instanceColor)
        slot.fit?.(pedestrianPalette(people, target.i));
      pose(slot, people, target, time);
      slot.id = target.id;
      replaced.add(target.i);
    }
    for (const slot of slots) slot.mesh.setEnabled(slot.id >= 0);
    const [a, b] = slots;
    const first = people.people[a.id],
      second = b && people.people[b.id];
    if (
      first?.social &&
      !people.reactions?.get(first)?.hit &&
      !people.reactions?.get(second)?.hit &&
      second?.social === first.social &&
      first.pair === -second.pair &&
      a.social &&
      b.social
    ) {
      // Let a live traffic reaction take precedence over a social pose.
      const elapsed = first.social - first.pause;
      for (const [slot, person] of [
        [a, first],
        [b, second],
      ]) {
        const response = people.reactions?.get(person);
        if (!response?.priority && !response?.startle && Math.abs(response?.turn ?? 0) < 0.03)
          slot.social.listen(elapsed);
      }
      encounter ??= a.social.create(scene);
      if (first.pair > 0) encounter.pose(a.social, b.social, first);
      else encounter.pose(b.social, a.social, second);
    } else encounter?.hide();
    return selected.length;
  };
}
