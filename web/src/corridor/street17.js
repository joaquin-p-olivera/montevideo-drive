import * as THREE from 'three';
import { pavementFinish } from '../pavement.js';
import { solanoFinish } from '../solano-walk.js';
import { roadWear } from '../road-wear.js';
import { loadDetail, roadUniforms } from '../rain.js';
import { buildTrees, crownRadiusY } from '../props.js';
import { canopyEye, canopyTime } from '../canopy.js';
import { vegetation as buceoFoliage } from '../rivera-lab/foliage.js';
import { treeTextures } from '../tree-textures.js';
import { buildPalms } from '../palms.js';
import { buildBusStops } from '../busstops.js';
import { InstanceCuller } from '../cull.js';

// All 16 tiles share the same projected metre grid. Anchor PBR maps and
// wheel wear to the render origin so neighbouring meshes meet at equal UVs.
const extent = [2048, 512];

export function streetUV(mesh, offset, period) {
  const p = mesh.geometry.attributes.position;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    uv[2 * i] = (p.getX(i) + offset.x) / period;
    uv[2 * i + 1] = (-p.getZ(i) - offset.z) / period;
  }
  mesh.geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

// These GLBs duplicate corners when cutting the surface against the 2 m
// terrain grid. Match horizontal coordinates (millimetres), not GLB indices.
// An open-addressed table avoids boxing a 36-bit key for every cut vertex.
// A slot stores a one-based index into the sidewalk, zero denotes empty.
function pointLookup(q) {
  const slots = new Uint32Array(THREE.MathUtils.ceilPowerOfTwo(2 * q.count + 1));
  const mask = slots.length - 1;
  return (p, i, insert) => {
    const x = Math.round(p.getX(i) * 1000),
      z = Math.round(p.getZ(i) * 1000);
    let k = (Math.imul(x, 73856093) ^ Math.imul(z, 19349663)) & mask;
    while (slots[k]) {
      const j = slots[k] - 1;
      if (x === Math.round(q.getX(j) * 1000) && z === Math.round(q.getZ(j) * 1000)) return j + 1;
      k = (k + 1) & mask;
    }
    if (insert) slots[k] = i + 1;
    return slots[k];
  };
}
export function curbFaces(road, walk) {
  const p = road.attributes.position,
    q = walk.attributes.position;
  const find = pointLookup(q),
    sidewalk = new Uint8Array(q.count),
    street = new Uint8Array(p.count);
  const walkId = new Uint32Array(q.count),
    streetId = new Uint32Array(p.count);
  for (let j = 0; j < q.count; j++) walkId[j] = find(q, j, true);
  const top = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    const id = find(p, i, false);
    if (!id) continue;
    const y = q.getY(id - 1),
      step = y - p.getY(i);
    if (!(step > 0.04 && step < 0.3)) continue;
    street[i] = sidewalk[id - 1] = 1;
    top[i] = y;
    streetId[i] = id;
  }
  for (let i = 0; i < q.count; i++) sidewalk[i] = sidewalk[walkId[i] - 1];
  road.setAttribute('curbEdge', new THREE.BufferAttribute(street, 1));
  walk.setAttribute('curbEdge', new THREE.BufferAttribute(sidewalk, 1));

  const boundary = new Map(),
    idx = road.index.array,
    stride = q.count + 1;
  for (let i = 0; i < idx.length; i += 3) {
    for (let j = 0; j < 3; j++) {
      const a = idx[i + j],
        b = idx[i + ((j + 1) % 3)];
      if (!(street[a] && street[b])) continue;
      const u = streetId[a],
        v = streetId[b];
      // Cancel shared interior edges. In particular, don't draw a wall
      // across a triangle whose three vertices all sit on the perimeter.
      const id = Math.min(u, v) * stride + Math.max(u, v);
      if (u !== v && !boundary.delete(id)) boundary.set(id, a * p.count + b);
    }
  }
  if (!boundary.size) return null;
  const pos = new Float32Array(boundary.size * 12),
    indices = new Uint32Array(boundary.size * 6);
  const level = new Uint8Array(boundary.size * 4),
    meters = new Float32Array(level.length);
  const normals = new Float32Array(pos.length);
  let n = 0;
  for (const link of boundary.values()) {
    const a = Math.floor(link / p.count),
      b = link % p.count;
    const x = p.getX(a),
      z = p.getZ(a),
      u = p.getX(b),
      v = p.getZ(b);
    const off = n * 12;
    pos[off] = pos[off + 9] = x;
    pos[off + 1] = p.getY(a);
    pos[off + 2] = pos[off + 11] = z;
    pos[off + 3] = pos[off + 6] = u;
    pos[off + 4] = p.getY(b);
    pos[off + 5] = pos[off + 8] = v;
    pos[off + 7] = top[b];
    pos[off + 10] = top[a];
    // Each wall has four private vertices. Its vertical plane has a
    // horizontal normal regardless of the street slope.
    const inv = 1 / Math.max(0.000001, Math.sqrt((x - u) ** 2 + (v - z) ** 2));
    for (let j = off; j < off + 12; j += 3) {
      normals[j] = (z - v) * inv;
      normals[j + 2] = (u - x) * inv;
    }
    const s = n * 4;
    indices[n * 6] = indices[n * 6 + 3] = s;
    indices[n * 6 + 1] = s + 1;
    indices[n * 6 + 2] = indices[n * 6 + 4] = s + 2;
    indices[n * 6 + 5] = s + 3;
    level[s + 2] = level[s + 3] = 1;
    const alongX = Math.abs(u - x) > Math.abs(v - z);
    meters[s] = meters[s + 3] = alongX ? x : z;
    meters[s + 1] = meters[s + 2] = alongX ? u : v;
    n++;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('curbLevel', new THREE.BufferAttribute(level, 1));
  g.setAttribute('curbMeters', new THREE.BufferAttribute(meters, 1));
  g.setIndex(new THREE.BufferAttribute(indices, 1));
  g.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  return g;
}

export function finish17(mat, kind, blank, fractures, wear) {
  const sidewalk = kind === 'sidewalk',
    curb = kind === 'curb';
  pavementFinish(mat, kind, blank, fractures, extent, wear);
  const finish = mat.onBeforeCompile;
  // Include non-standard shader resources in the streamed layer inventory.
  mat.uniforms = {
    fractures: { value: fractures },
    mask: { value: blank },
    wear: { value: wear },
    aggregate: roadUniforms.uAggregate,
    drainage: roadUniforms.uDrainage,
  };
  mat.onBeforeCompile = (shader, renderer) => {
    finish(shader, renderer);
    // Keep street grime and tyre tracks in the corridor frame. The source
    // shader also has surveyed features unique to Solano and Arrascaeta.
    shader.vertexShader = shader.vertexShader.replace(
      'vPavement = position;',
      'vPavement = (modelMatrix * vec4(position,1.)).xyz;'
    );
    if (!curb) {
      shader.vertexShader =
        'attribute float curbEdge; varying float edgeWeight;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\n edgeWeight=curbEdge;'
        );
      shader.fragmentShader = 'varying float edgeWeight;\n' + shader.fragmentShader;
    }
    shader.fragmentShader = shader.fragmentShader
      .replace(solanoFinish(kind), '')
      .replaceAll('eastNorth-vec2(110.99,224.29)', 'vec2(9999.)')
      .replace('texture2D(uContact,eastNorth/uStreetSize+.5).r', curb ? '.23' : '.34*pow(edgeWeight,5.)')
      .replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\n radiance *= .52;');
    if (sidewalk)
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        `
      #include <map_fragment>
      vec2 paving=vMapUv;
      const bool strip=false;
      const float vRambla=0.;
      diffuseColor.rgb=vec3(.144,.130,.109)*dot(diffuseColor.rgb,vec3(.2126,.7152,.0722))/.11;
    `
      );
  };
  return mat;
}

async function surfaces(renderer, origin, route) {
  const loader = new THREE.TextureLoader().setPath('./textures/');
  const maps = await Promise.all(
    [
      'asphalt_02_diff',
      'asphalt_02_nor',
      'asphalt_02_rough',
      'concrete_tiles_diff',
      'concrete_tiles_nor',
      'concrete_tiles_rough',
      'leafy_grass_diff',
      'fractures',
    ].map(async (name) => {
      const map = await loader.loadAsync(name === 'fractures' ? 'fractures.png' : name + '_1k.jpg');
      map.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      map.wrapS = map.wrapT = THREE.RepeatWrapping;
      if (name.endsWith('_diff')) map.colorSpace = THREE.SRGBColorSpace;
      return map;
    })
  );
  const [road, rNormal, rRough, walk, wNormal, wRough, lawn, fractures] = maps;
  const wear = roadWear(extent, [
    { pts: route.points.map(([x, y]) => [x - origin[0], y - origin[1]]), lane: 1.4, width: 6, two_way: true },
  ]);
  const blank = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  blank.needsUpdate = true;
  // No measured driveways or tree pit radii in this regional export.
  Object.defineProperties(blank.userData, { drives: { value: blank }, roots: { value: blank } });
  const paving = (kind, opts) =>
    finish17(
      new THREE.MeshStandardMaterial({ ...opts, side: THREE.DoubleSide }),
      kind,
      blank,
      fractures,
      wear
    );
  return {
    road: paving('road', {
      map: road,
      normalMap: rNormal,
      roughnessMap: rRough,
      normalScale: new THREE.Vector2(0.8, 0.8),
      color: 0xd2dceb,
    }),
    sidewalk: paving('sidewalk', { map: walk, normalMap: wNormal, roughnessMap: wRough }),
    curb: paving('curb', { color: 0x9a9893, roughness: 0.85 }),
    terrain: new THREE.MeshStandardMaterial({ map: lawn, color: 0xb4c193, roughness: 0.94 }),
  };
}

function install(group, prototype, fn) {
  const parts = group.children.filter((m) => m.userData.prototype === prototype);
  if (!parts.length) return;
  const first = parts[0],
    pose = new THREE.Matrix4();
  const p = new THREE.Vector3(),
    q = new THREE.Quaternion(),
    scale = new THREE.Vector3();
  for (let i = 0; i < first.count; i++) {
    first.getMatrixAt(i, pose);
    pose.decompose(p, q, scale);
    fn(p.add(group.position), q, scale);
  }
  group.remove(...parts);
  for (const part of parts) {
    part.geometry.dispose();
    part.material.dispose();
    part.dispose();
  }
}

// Keep the Buceo prototypes shared across tiles. Rebuilding the branches
// or painting an atlas during attach would block the driving frame.
function templates(detail) {
  const trees = buildTrees(
    [[0, 0, 0, 9, 3, '']],
    { default: [0.12, 0.24, 0.07] },
    { ...detail, terminal: true }
  );
  for (const t of trees) {
    buceoFoliage(t, null, true);
    if (t.name === 'tree-crowns') t.userData.noAO = true;
  }
  const shelters = buildBusStops([[0, 0, 0, 0, 2]]).meshes;
  const stops = buildBusStops([[0, 0, 0, 0, 0]]).meshes;
  return { trees, shelters, stops };
}

const up = new THREE.Vector3(0, 1, 0);
export function vegetation(group, library) {
  const trees = [],
    palms = [],
    shelters = [],
    stops = [];
  install(group, 'tree', (p, q, s) =>
    trees.push({ x: p.x, y: p.y, z: p.z, h: s.y, r: Math.min(s.x, 4.6, s.y * 0.5) })
  );
  install(group, 'palm', (p, q, s) => palms.push([p.x, -p.z, p.y, s.y, 0]));
  // Regional shelters run along +X, Buceo models along +Z.
  for (const [kind, out] of [
    ['bus_shelter', shelters],
    ['bus_stop', stops],
  ])
    install(group, kind, (p, q) =>
      out.push(
        new THREE.Matrix4()
          .makeRotationFromQuaternion(q)
          .multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2))
          .setPosition(p)
      )
    );

  const culler = new InstanceCuller(true);
  const pose = new THREE.Matrix4(),
    rot = new THREE.Quaternion(),
    scale = new THREE.Vector3();
  const colour = new THREE.Color(),
    pos = new THREE.Vector3();
  function add(mesh) {
    // Positions stored on the instance are in render metres, as expected by
    // both InstanceCuller and canopyEye. Cancel the parent tile translation.
    mesh.position.copy(group.position).negate();
    group.add(mesh);
    culler.add(mesh, { fixedDistance: true, maxDist: 205, margin: 21 });
  }
  for (const [models, items] of [
    [library.trees, trees],
    [library.shelters, shelters],
    [library.stops, stops],
  ]) {
    if (!items.length) continue;
    for (const src of models) {
      const mesh = new THREE.InstancedMesh(src.geometry, src.material, items.length);
      mesh.name = src.name;
      mesh.customDepthMaterial = src.customDepthMaterial;
      mesh.userData = { ...src.userData };
      mesh.castShadow = src.castShadow && src.userData.instanceLOD?.near !== false;
      mesh.receiveShadow = src.receiveShadow;
      const leaves = src.name === 'tree-crowns';
      items.forEach((point, i) => {
        if (point.isMatrix4) {
          mesh.setMatrixAt(i, point);
          return;
        }
        const { x, y, z, h, r } = point;
        rot.setFromAxisAngle(up, x * 2.399 - z * 0.17);
        if (leaves) {
          const rv = crownRadiusY(h, r, 1, h > 12 ? 4.4 : 3.4);
          const jitter = 1 + 0.115 * Math.sin(x * 2.53 + z * 0.69);
          pos.set(x, y + h - rv, z);
          scale.set(r * jitter, rv, r * (2 - jitter));
          mesh.setColorAt(
            i,
            colour.setRGB(1.04, 0.85, 0.68).multiplyScalar(1 + 0.16 * Math.sin(x * 0.783 - z * 2.63))
          );
        } else {
          const girth = Math.min(0.9 + h * 0.13, r * 1.1);
          pos.set(x, y - 0.2, z);
          scale.set(girth, h, girth);
        }
        mesh.setMatrixAt(i, pose.compose(pos, rot, scale));
      });
      add(mesh);
    }
  }
  for (const mesh of buildPalms(palms)) {
    if (mesh.name === 'palm-crowns') mesh.userData.noAO = true;
    add(mesh);
  }
  return culler;
}

export async function street17({ renderer, camera, origin, route }) {
  const [detail, materials] = await Promise.all([
    treeTextures(),
    surfaces(renderer, origin, route),
    loadDetail(renderer),
  ]);
  roadUniforms.uWear.value = 1;
  const library = templates(detail),
    cullers = new Map(),
    curbs = new WeakMap();
  return {
    style(group, { layer }) {
      for (const mesh of group.children) {
        if (!mesh.isMesh) continue;
        mesh.receiveShadow = true;
        mesh.castShadow = layer === 'props';
        const kind = layer === 'terrain' ? 'terrain' : mesh.name;
        if (layer !== 'props' && materials[kind]) {
          streetUV(mesh, group.position, kind === 'terrain' ? 6 : kind === 'road' ? 3 : 1.85);
          mesh.material.dispose();
          mesh.material = materials[kind];
        }
      }
      if (layer === 'props') cullers.set(group, vegetation(group, library));
      if (layer === 'streets') {
        const road = group.getObjectByName('road'),
          walk = group.getObjectByName('sidewalk');
        if (road && walk) curbs.set(group, curbFaces(road.geometry, walk.geometry));
      }
    },
    // Install only after collision indexing. Generate geometry in the
    // earlier styling slice so the mount step stays cheap.
    mounted(group) {
      const g = curbs.get(group);
      if (!g) return;
      curbs.delete(group);
      const curb = new THREE.Mesh(g, materials.curb);
      curb.name = 'curb';
      curb.receiveShadow = true;
      group.add(curb);
    },
    follow(position, dt) {
      camera.updateMatrixWorld();
      canopyEye.value.copy(camera.position);
      canopyTime.value += dt;
      for (const c of cullers.values()) c.update(camera, dt, !c.lastView);
    },
    detach(group) {
      cullers.delete(group);
      curbs.get(group)?.dispose();
      curbs.delete(group);
    },
    dispose() {
      cullers.clear();
      for (const source of Object.values(library).flat()) source.dispose();
      for (const map of Object.values(detail.foliage)) map.dispose();
    },
  };
}
