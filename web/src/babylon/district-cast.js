import { nearWalkers } from './people.js';
import { Mesh, PBRMaterial, VertexData, VertexBuffer } from '@babylonjs/core';
import { channel } from './surface-data.js';
import { assetBytes, assetStreams } from './asset-streams.js';

// Preserve the fleet atlas but fit it to the new bumper planes. Never
// change the source plate shared by the regular sedan LOD.
function fittedPlate(plate, type) {
  const { position } = plate.attributes;
  const copy = channel(position.array.slice(), 3);
  const [back, front] = type === 'sedan' ? [-1.92, 2.173] : [-2.122, 2.201];
  for (let i = 0; i < position.count; i++)
    copy.setXYZ(i, position.getX(i) < 0 ? back : front, position.getY(i), position.getZ(i));
  return { ...plate, attributes: { ...plate.attributes, position: copy } };
}

export function installBodies(loaded, bytes) {
  const groups = Object.fromEntries(assetStreams(bytes).parts.map(({ name, geometry }) => [name, geometry]));
  for (const type of ['sedan', 'van']) {
    const model = loaded[type];
    if (!model) continue;
    const parts = { plate: fittedPlate(model.plate, type) };
    for (const key of ['body', 'paint', 'rear', 'front', 'glass']) {
      const piece = groups[type + '-' + key];
      if (!piece) throw Error('Missing district vehicle part ' + key);
      parts[key] = piece;
    }
    // Keep axle spacing, the moving wheels, contact geometry and the GE body.
    // Use the lightweight delivery shell across the entire middle range.
    if (type === 'van') {
      Object.assign(model, parts);
      model.running.chassis = parts.body;
      delete model.detail;
    } else {
      model.detail = parts;
      model.districtLod = true;
    }
  }
}

export function decodeCycle(buffer) {
  const [magic, count, faces, steps] = new Uint32Array(buffer, 0, 4);
  if (magic !== 0x4b4c4157 || count !== 3273 || faces !== 4672 || steps !== 20)
    throw Error('Invalid walk cycle');
  const indices = new Uint16Array(buffer, 16, faces * 3);
  if (indices.some((i) => i >= count)) throw Error('Invalid skin index');
  const ids = new Uint8Array(buffer, 16 + 6 * faces, count);
  let offset = 16 + 6 * faces + count + (count % 2);
  const frames = [];
  for (let i = 0; i < steps; i++) {
    const p = new Int16Array(buffer, offset, count * 3);
    const n = new Int8Array(buffer, offset + count * 6, count * 3);
    frames.push({
      positions: Float32Array.from(p, (x) => x * 0.0001),
      normals: Float32Array.from(n, (x) => x / 127),
    });
    offset += 9 * count + (count % 2);
  }
  if (offset !== buffer.byteLength || ids.some((id) => id > 4)) throw Error('Invalid walk samples');
  return { indices, ids, frames };
}

function walker(scene, cycle, material) {
  const mesh = new Mesh('npc-district-walker', scene);
  const data = new VertexData();
  data.positions = cycle.frames[0].positions.slice();
  data.normals = cycle.frames[0].normals.slice();
  data.colors = new Float32Array(cycle.ids.length * 4).fill(1);
  data.indices = cycle.indices;
  data.applyToMesh(mesh, true);
  mesh.material = material;
  mesh.receiveShadows = true;
  mesh.setEnabled(false);
  // Bound the complete stride instead of the first sample only.
  mesh.alwaysSelectAsActiveMesh = true;
  let last = -1,
    outfit = null;
  return (people, i, id, time) => {
    if (i === undefined) {
      mesh.setEnabled(false);
      return;
    }
    mesh.setEnabled(true);
    const source = people.torso,
      a = source.instanceMatrix.array,
      k = i * 16;
    const p = people.people[id];
    const phase = (time * p.speed * 5.2 + p.phase) / (2 * Math.PI);
    const frame = Math.floor((phase - Math.floor(phase)) * cycle.frames.length);
    if (last !== frame) {
      const f = cycle.frames[frame];
      mesh.updateVerticesData(VertexBuffer.PositionKind, f.positions);
      mesh.updateVerticesData(VertexBuffer.NormalKind, f.normals);
      last = frame;
    }
    const { skinTint, hairTint } = source.geometry.attributes;
    if (outfit !== id) {
      const tint = (t) => [t.getX(i), t.getY(i), t.getZ(i)];
      const palette = [
        tint(source.instanceColor),
        [0, 1, 2].map((j) => people.legs.instanceColor.array[i * 6 + j]),
        tint(skinTint),
        tint(hairTint),
        [0.05, 0.044, 0.038],
      ];
      cycle.ids.forEach((part, j) => data.colors.set(palette[part], 4 * j));
      mesh.updateVerticesData(VertexBuffer.ColorKind, data.colors);
      outfit = id;
    }
    const bob = 0.012 - 0.045 * Math.sin(time * p.speed * 5.2 + p.phase) ** 2;
    mesh.position.set(a[k + 12] + 116, a[k + 13] - 15 - bob * p.scale, a[k + 14] + 188);
    mesh.rotation.y = Math.atan2(-a[k + 2], a[k]);
    mesh.scaling.setAll(p.scale);
  };
}

export async function districtCast(scene, loaded, wardrobe) {
  const [fleet, animation] = await Promise.all(
    ['district.glb', 'walk.bin'].map((file) => assetBytes('./models/buceo/' + file + '.gz', true))
  );
  const cycle = decodeCycle(animation);
  installBodies(loaded, fleet);
  const material = new PBRMaterial('Walker clothes', scene);
  material.roughness = 0.89;
  material.metallic = 0;
  material.backFaceCulling = false;
  const pool = Array.from({ length: 4 }, () => walker(scene, cycle, material));
  const replaced = new Set();
  const detail = wardrobe && nearWalkers(scene, wardrobe);
  let skinned = 0;
  function update(people, eye, time, level) {
    replaced.clear();
    const candidates = [],
      a = people.torso.instanceMatrix.array;
    for (let i = 0; i < people.torso.count; i++) {
      const id = people._packed[i],
        p = people.people[id];
      const d = (eye.x - a[i * 16 + 12]) ** 2 + (eye.y + a[i * 16 + 14]) ** 2 + (eye.z - a[i * 16 + 13]) ** 2;
      if (d > (level === 2 ? 22 : 14) ** 2) continue;
      // A stationary walker at a crossing keeps the existing idle pose.
      const feet = people.feet.instanceMatrix.array;
      const idle =
        p.pause > 0 ||
        (Math.abs(feet[32 * i + 13] - feet[32 * i + 29]) < 0.000001 &&
          Math.hypot(feet[32 * i + 12] - feet[32 * i + 28], feet[32 * i + 14] - feet[32 * i + 30]) < 0.24);
      if (!idle || detail) candidates.push({ i, id, d, idle });
    }
    candidates.sort((a, b) => a.d - b.d);
    skinned = detail?.(candidates, people, time, level, replaced) ?? 0;
    const walking = detail ? candidates.filter((c) => !c.idle && !replaced.has(c.i)) : candidates;
    pool.forEach((pose, k) => {
      const target = k + skinned < (level === 2 ? 4 : 2) && walking[k];
      if (!target) {
        pose(people);
        return;
      }
      replaced.add(target.i);
      pose(people, target.i, target.id, time);
    });
  }
  return {
    replaced,
    update,
    get skinned() {
      return skinned;
    },
  };
}
