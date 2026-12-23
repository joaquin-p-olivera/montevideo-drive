// Low rubble-stone parapet along the seaward edge of the Rambla promenade (Mapillary photos of the
// Rambla Republica de Chile: grey stone wall ~0.55 m above the paving with a concrete coping).
import * as THREE from 'three';
import { toModel } from './model-space.js';
import { loadTiled, exteriorMaterial, PLASTER } from './exterior.js';
import { parapetSegments } from './beach.js';

function insideAny(rings, x, y) {
  let c = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i],
        [xj, yj] = ring[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
    }
  }
  return c;
}

function* wallSections(line) {
  for (let i = 1; i < line.length; i++) yield* parapetSegments(line[i - 1], line[i]);
}

export function buildRamblaWall(rambla, ground) {
  if (!rambla || !rambla.edge || !rambla.edge.length) return [];
  const rings = rambla.walk || [];
  const parts = [];
  for (const line of rambla.edge) {
    for (const [[ax, ay], [bx, by]] of wallSections(line)) {
      const len = Math.hypot(bx - ax, by - ay);
      if (len < 0.3) continue;
      const mx = (ax + bx) / 2,
        my = (ay + by) / 2,
        nx = -(by - ay) / len,
        ny = (bx - ax) / len;
      // promenade side: the normal that points into the cb_AceraRambla polygon
      const side = insideAny(rings, mx + nx * 0.8, my + ny * 0.8) ? 1 : -1;
      const zProm = ground.heightAt(mx + nx * side * 1.2, my + ny * side * 1.2);
      const zOut = ground.heightAt(mx - nx * side * 1.5, my - ny * side * 1.5);
      const top = zProm + 0.55,
        bottom = Math.min(zProm, zOut) - 0.6;
      // the wall stands just outside the paving
      parts.push([
        mx - nx * side * 0.18,
        my - ny * side * 0.18,
        bottom,
        top,
        len + 0.05,
        Math.atan2(by - ay, bx - ax),
      ]);
    }
  }
  const box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const stone = loadTiled('gravel_concrete_diff');
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x9a948b, map: stone, roughness: 0.95 });
  // world-space texture so the stone pattern runs on along the wall instead of stretching per box
  wallMat.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'varying vec3 vStoneW;\n' +
      shader.vertexShader.replace(
        '#include <worldpos_vertex>',
        '#include <worldpos_vertex>\n vStoneW = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;'
      );
    shader.fragmentShader =
      'varying vec3 vStoneW;\n' +
      shader.fragmentShader.replace(
        '#include <map_fragment>',
        `
      vec3 sw = vStoneW * 0.45;
      vec4 sampledDiffuseColor = texture2D(map, abs(vNormal.y) > 0.5 ? sw.xz : vec2(sw.x + sw.z, sw.y));
      diffuseColor *= sampledDiffuseColor;`
      );
  };
  const capMat = new THREE.MeshStandardMaterial({ color: 0xbdb8ad, roughness: 0.85 });
  const wall = new THREE.InstancedMesh(box, wallMat, parts.length);
  const cap = new THREE.InstancedMesh(box, capMat, parts.length);
  const m = new THREE.Matrix4(),
    q = new THREE.Quaternion(),
    UP = new THREE.Vector3(0, 1, 0);
  parts.forEach(([x, y, b, t, len, a], i) => {
    q.setFromAxisAngle(UP, a);
    m.compose(toModel(x, y, b), q, new THREE.Vector3(len, t - b, 0.36));
    wall.setMatrixAt(i, m);
    m.compose(toModel(x, y, t), q, new THREE.Vector3(len, 0.07, 0.44));
    cap.setMatrixAt(i, m);
  });
  for (const mesh of [wall, cap]) {
    mesh.castShadow = mesh.receiveShadow = true;
  }
  wall.name = 'rambla-wall';
  console.info('[world] rambla parapet segments', parts.length);
  return [wall, cap];
}

// Parador / baños on the promenade at Rambla Republica de Chile, between Solano Lopez and Arrascaeta
// (orthophoto footprint ~17 x 6 m, Mapillary photos): white walls, a flat roof slab with a grey
// overhanging edge, vent louvres on the street side, and at the end towards Solano Lopez an open
// porch on square pillars with a concrete bench; a lower grey annex on the beach side.
const PARADOR = { center: [251.0, 34.8], dir: [0.917, 0.399], length: 17.0, depth: 6.0, height: 3.2 };

export function buildParador(ground) {
  const { center, dir, length, depth, height } = PARADOR;
  if (!ground.inside(...center)) return [];
  const across = [-dir[1], dir[0]];
  const z0 = ground.heightAt(center[0] + across[0] * 4, center[1] + across[1] * 4); // promenade level
  const ang = Math.atan2(dir[1], dir[0]);
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ang);
  const boxes = { wall: [], slab: [], grey: [], dark: [] };
  // u along the building (from the Solano end), v across (positive towards the street), z above the promenade
  const add = (kind, u0, u1, v0, v1, zb, zt) => boxes[kind].push([u0, u1, v0, v1, zb, zt]);
  const porch = 4.2,
    L = length,
    D = depth / 2;
  add('wall', porch, L, -D, D, -0.6, height); // closed block
  add('wall', 0, porch, -D, -D + 0.25, -0.6, height); // porch back wall (beach side)
  for (const u of [0.15, porch - 0.15]) add('wall', u - 0.17, u + 0.17, D - 0.35, D, -0.6, height); // pillars
  add('wall', 0, 0.3, -D, -D + 2.2, -0.6, height); // porch side wall
  add('grey', 0.4, porch - 0.4, -D + 0.25, -D + 0.75, 0, 0.45); // bench along the back wall
  add('slab', -0.35, L + 0.35, -D - 0.35, D + 0.45, height, height + 0.28); // roof slab with overhang
  add('grey', -0.36, L + 0.36, -D - 0.36, D + 0.46, height + 0.05, height + 0.23); // grey slab edge band
  add('dark', 5.2, 5.8, D, D + 0.02, 1.4, 2.0); // small window
  for (const u of [8.0, 10.2]) add('grey', u, u + 1.5, D, D + 0.03, 2.2, 2.7); // vent louvres
  add('dark', 12.4, 13.5, D, D + 0.03, 0, 2.2); // service door
  add('grey', 2.0, L - 1.0, -D - 6.0, -D, -0.6, 2.5); // lower annex towards the beach
  const mats = {
    wall: (() => {
      const m = exteriorMaterial();
      m.color.set(0xf1efe9);
      return m;
    })(),
    slab: new THREE.MeshStandardMaterial({ color: 0xe9e7e1, roughness: 0.8 }),
    grey: new THREE.MeshStandardMaterial({ color: 0xa6a8a8, roughness: 0.85 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x3a3f42, roughness: 0.6 }),
  };
  const geo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const m = new THREE.Matrix4(),
    out = [];
  for (const [kind, list] of Object.entries(boxes)) {
    const mesh = new THREE.InstancedMesh(kind === 'wall' ? geo.clone() : geo, mats[kind], list.length);
    list.forEach(([u0, u1, v0, v1, zb, zt], i) => {
      const u = (u0 + u1) / 2 - L / 2,
        v = (v0 + v1) / 2;
      const x = center[0] + dir[0] * u + across[0] * v,
        y = center[1] + dir[1] * u + across[1] * v;
      m.compose(toModel(x, y, z0 + zb), q, new THREE.Vector3(u1 - u0, zt - zb, v1 - v0));
      mesh.setMatrixAt(i, m);
    });
    if (kind === 'wall')
      mesh.geometry.setAttribute(
        'finishData',
        new THREE.InstancedBufferAttribute(Float32Array.from(list.flatMap(([u0]) => [PLASTER, u0, 0])), 3)
      );
    mesh.castShadow = mesh.receiveShadow = true;
    out.push(mesh);
  }
  out[0].name = 'parador';
  return out;
}
