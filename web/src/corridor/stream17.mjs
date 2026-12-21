import {
  Box3,
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
} from 'three';
import { mergeAttributes } from 'three/addons/utils/BufferGeometryUtils.js';

// A single queue for the two network slots. Grant one main-thread slice
// per animation frame. A now-needed collision layer outranks speculative
// detail. Abort removes queued work even when a hidden tab stops its RAF.
export function frameSlots(priority) {
  const queue = [];
  let scheduled = false;
  function schedule() {
    if (scheduled || !queue.length) return;
    scheduled = true;
    const run = () => {
      scheduled = false;
      if (!queue.length) return;
      queue.sort((a, b) => priority(a.task) - priority(b.task));
      queue.shift().finish();
      schedule();
    };
    if (globalThis.requestAnimationFrame) globalThis.requestAnimationFrame(run);
    else setTimeout(run);
  }
  return (task, signal) =>
    new Promise((resolve) => {
      if (signal.aborted) return resolve();
      const slot = {
        task,
        finish() {
          signal.removeEventListener('abort', abort);
          resolve();
        },
      };
      function abort() {
        queue.splice(queue.indexOf(slot), 1);
        slot.finish();
      }
      signal.addEventListener('abort', abort);
      queue.push(slot);
      schedule();
    });
}

// Only for the SHA-verified S16 package. Its buildings and props use flat,
// indexed FLOAT VEC3 + UINT triangles, no sparse data, textures or hierarchy.
// New catalogs, terrain and streets stay on the generic GLTFLoader path.
const packedRevision = '8b6d5be85ee3012a5be6bb6c740869dcdbc1bd40c959b70b3b5e5193f7d506bc';
export function decodePacked(bytes, revision, layer) {
  if (revision !== packedRevision || (layer !== 'buildings' && layer !== 'props')) return;
  const jsonBytes = new DataView(bytes).getUint32(12, true);
  const doc = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 20, jsonBytes)));
  const begin = 28 + jsonBytes;
  function attribute(i, index = false) {
    const a = doc.accessors[i],
      view = doc.bufferViews[a.bufferView];
    const Typed = index ? Uint32Array : Float32Array;
    const size = index ? 1 : 3;
    return new BufferAttribute(new Typed(bytes, begin + view.byteOffset, a.count * size), size);
  }
  function geometry(primitive) {
    const g = new BufferGeometry();
    const { POSITION, NORMAL } = primitive.attributes;
    g.setAttribute('position', attribute(POSITION));
    g.setAttribute('normal', attribute(NORMAL));
    g.setIndex(attribute(primitive.indices, true));
    const { min, max } = doc.accessors[POSITION];
    g.boundingBox = new Box3(new Vector3(...min), new Vector3(...max));
    return g;
  }
  function material(primitive) {
    const p = doc.materials[primitive.material].pbrMetallicRoughness;
    const m = new MeshStandardMaterial({
      side: DoubleSide,
      roughness: p.roughnessFactor,
      metalness: p.metallicFactor,
    });
    m.color.fromArray(p.baseColorFactor);
    return m;
  }
  const group = new Group();
  if (layer === 'buildings') {
    // Every building in this version has the same opaque plaster.
    const plaster = material(doc.meshes[0].primitives[0]);
    for (const node of doc.nodes) {
      const part = doc.meshes[node.mesh].primitives[0];
      const mesh = new Mesh(geometry(part), plaster);
      mesh.name = mesh.userData.name = node.name;
      group.add(mesh);
    }
  } else {
    // Instance at decode time. GLTFLoader would first construct hundreds of
    // temporary Object3D hierarchies and clone their child meshes.
    const byMesh = new Map();
    for (const node of doc.nodes) {
      if (!byMesh.has(node.mesh)) byMesh.set(node.mesh, []);
      byMesh.get(node.mesh).push(node);
    }
    const mat = new Matrix4(),
      pos = new Vector3(),
      q = new Quaternion(),
      scale = new Vector3();
    for (const [id, nodes] of byMesh) {
      const def = doc.meshes[id];
      const meshes = def.primitives.map((part, i) => {
        const mesh = new InstancedMesh(geometry(part), material(part), nodes.length);
        mesh.name = i ? def.name + '_' + i : def.name;
        mesh.userData.prototype = nodes[0].extras.prototype;
        group.add(mesh);
        return mesh;
      });
      nodes.forEach((node, i) => {
        mat.compose(pos.fromArray(node.translation), q.fromArray(node.rotation), scale.fromArray(node.scale));
        for (const mesh of meshes) mesh.setMatrixAt(i, mat);
      });
    }
  }
  return group;
}

// The manager supplies the exact visible building IDs at attachment and
// whenever ownership changes. Allocate one index array and let visibility()
// fill it then, rather than constructing a second temporary JS index list.
export function packedBatch(geometries) {
  const geometry = new BufferGeometry();
  for (const name of Object.keys(geometries[0].attributes)) {
    const attrs = geometries.map((g) => g.attributes[name]);
    if (attrs.some((a) => !a)) return;
    const attr = mergeAttributes(attrs);
    if (!attr) return;
    geometry.setAttribute(name, attr);
  }
  const length = geometries.reduce((n, g) => n + g.index.count, 0);
  const Index = geometry.attributes.position.count > 65535 ? Uint32Array : Uint16Array;
  geometry.setIndex(new BufferAttribute(new Index(length), 1));
  return geometry;
}
