// Bus stops by their real type (IM paradas layer, checked against Mapillary 2026 on Rivera and the Rambla):
//   0  sign pole only ("Sin refugio")
//   1  the old wooden shelter: four posts, slatted back, bench and a pitched sheet roof ("Madera")
//   2  the modern metal shelter: flat roof on back posts, glass back pane, bench ("Basico", "Chapa", "Otros")
//   3  the modern shelter with a lit advertising panel at one end
// Local frame of every stop: +x points to the street (the heading the pipeline stores), z runs along the curb.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { toModel } from './model-space.js';

const UP = new THREE.Vector3(0, 1, 0);
const lin = (rgb) => rgb.map((v) => Math.pow(v, 2.2));

function part(geo, rgb) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal'].includes(k)) g.deleteAttribute(k);
  const c = new Float32Array(g.attributes.position.count * 3);
  const l = lin(rgb);
  for (let i = 0; i < c.length; i += 3) c.set(l, i);
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}

const box = (sx, sy, sz, x, y, z, rgb) => part(new THREE.BoxGeometry(sx, sy, sz).translate(x, y, z), rgb);

// Stop sign: grey pole with a white plate, blue band on top, facing along the street so buses see it.
function signPole(x, z) {
  const blue = [0.09, 0.24, 0.45],
    white = [0.92, 0.93, 0.92];
  // The two faces are perpendicular to the curb. No invented route numbers.
  const parts = [
    part(new THREE.CylinderGeometry(0.032, 0.042, 2.7, 10).translate(x, 1.35, z), [0.4, 0.42, 0.44]),
    box(0.4, 0.51, 0.07, x, 2.45, z, white),
    box(0.376, 0.485, 0.076, x, 2.45, z, blue),
    box(0.217, 0.228, 0.083, x, 2.46, z, white),
    box(0.175, 0.085, 0.09, x, 2.49, z, blue),
  ];
  for (const dx of [-0.073, 0.073]) {
    parts.push(
      box(0.04, 0.038, 0.083, x + dx, 2.334, z, white),
      box(0.035, 0.033, 0.09, x + dx, 2.39, z, blue)
    );
  }
  return parts;
}

function bench(x, len, rgb, legRgb) {
  const parts = [box(0.36, 0.05, len, x, 0.46, 0, rgb)];
  for (const z of [-len / 2 + 0.2, len / 2 - 0.2]) parts.push(box(0.3, 0.44, 0.05, x, 0.22, z, legRgb));
  return parts;
}

function woodenShelter(roofRgb, open = false) {
  const wood = [0.36, 0.22, 0.12],
    dark = [0.25, 0.15, 0.08];
  const L = 3.2,
    D = 1.5,
    H = 2.25;
  const parts = [];
  for (const x of [-D / 2, D / 2])
    for (const z of [-L / 2, L / 2]) parts.push(box(0.1, H, 0.1, x, H / 2, z, dark));
  if (open) {
    // Rivera at Asturias, Mapillary 1292978515674425. Open frame and concrete bench supports.
    for (const x of [-0.75, 0.75]) parts.push(box(0.15, 0.18, 3.64, x, H - 0.022, 0, dark));
    for (const z of [-1.6, 1.6]) {
      parts.push(box(1.92, 0.14, 0.12, 0, H - 0.04, z, dark), box(0.09, 0.73, 0.09, 0, H + 0.32, z, dark));
    }
    parts.push(
      box(0.42, 0.075, 2.72, -0.26, 0.47, 0, wood),
      box(0.105, 0.1, 3.74, 0, H + 0.43, 0, dark),
      box(0.068, 0.156, 1.63, 0, H + 0.65, 0, dark)
    );
    for (const z of [-1, 1]) parts.push(box(0.4, 0.44, 0.19, -0.26, 0.22, z, [0.59, 0.575, 0.54]));
    for (const z of [-0.78, 0.78]) parts.push(box(0.058, 0.17, 0.07, 0, H + 0.55, z, dark));
  } else {
    for (let k = 0; k < 6; k++) parts.push(box(0.04, 0.16, L - 0.1, -D / 2, 0.45 + k * 0.27, 0, wood));
    // half-height side boards at both ends
    for (const z of [-L / 2, L / 2])
      for (let k = 0; k < 3; k++) parts.push(box(D - 0.1, 0.16, 0.04, 0, 0.6 + k * 0.27, z, wood));
    parts.push(...bench(-D / 2 + 0.25, L - 0.4, wood, dark));
  }
  // pitched sheet roof, ridge along the curb, a little overhang on every side
  const run = D / 2 + 0.25,
    rise = 0.42,
    w = Math.hypot(run, rise),
    a = Math.atan2(rise, run);
  for (const s of [-1, 1]) {
    const slab = new THREE.BoxGeometry(w, 0.04, L + 0.5)
      .rotateZ(-s * a)
      .translate((s * run) / 2, H + rise / 2 + 0.02, 0);
    parts.push(part(slab, roofRgb));
    if (open) {
      for (let i = -15; i <= 15; i++) {
        const seam = new THREE.BoxGeometry(w, 0.024, 0.034)
          .rotateZ(-s * a)
          .translate((s * run) / 2, H + rise / 2 + 0.05, i * 0.12);
        parts.push(part(seam, roofRgb));
      }
    }
  }
  if (open) return mergeGeometries(parts);
  // gable boards closing the roof ends
  const tri = new THREE.BufferGeometry();
  const ends = [];
  for (const z of [-L / 2 - 0.02, L / 2 + 0.02])
    ends.push(-run, H, z, run, H, z, 0, H + rise, z, run, H, z, -run, H, z, 0, H + rise, z);
  tri.setAttribute('position', new THREE.Float32BufferAttribute(ends, 3));
  tri.computeVertexNormals();
  parts.push(part(tri, wood));
  return mergeGeometries(parts);
}

function metalShelter(withAd) {
  const steel = [0.5, 0.52, 0.54],
    roof = [0.36, 0.38, 0.4];
  const L = 3.6,
    H = 2.4;
  const parts = [];
  for (const z of [-L / 2 + 0.1, L / 2 - 0.1]) parts.push(box(0.08, H, 0.08, -0.6, H / 2, z, steel));
  parts.push(box(1.55, 0.08, L + 0.2, 0.05, H + 0.02, 0, roof));
  parts.push(box(0.06, 0.06, L, -0.6, 0.12, 0, steel), box(0.06, 0.06, L, -0.6, H - 0.06, 0, steel));
  for (const z of [-0.55, 0.55]) parts.push(box(0.042, H - 0.16, 0.046, -0.6, H / 2, z, steel));
  parts.push(box(0.055, 0.11, L + 0.21, 0.82, H, 0, steel));
  parts.push(...bench(-0.35, 1.8, steel, steel));
  if (withAd) parts.push(box(1.25, 1.9, 0.16, -0.05, 1.15, L / 2 + 0.12, [0.2, 0.21, 0.22]));
  return mergeGeometries(parts);
}

function glassPane() {
  return new THREE.BoxGeometry(0.02, 2.1, 3.3).translate(-0.6, 1.25, 0);
}

function adFaces() {
  const g = [];
  for (const s of [-1, 1])
    g.push(
      new THREE.PlaneGeometry(1.05, 1.65)
        .rotateY(s > 0 ? 0 : Math.PI)
        .translate(-0.05, 1.18, 1.92 + s * 0.085)
    );
  return mergeGeometries(g);
}

function adTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 200;
  const x = c.getContext('2d');
  const grd = x.createLinearGradient(0, 0, 0, 200);
  grd.addColorStop(0, '#e9eef2');
  grd.addColorStop(0.55, '#c7d6e2');
  grd.addColorStop(1, '#2d5f8a');
  x.fillStyle = grd;
  x.fillRect(0, 0, 128, 200);
  x.fillStyle = '#d23a2a';
  x.fillRect(12, 18, 104, 30);
  x.fillStyle = '#1b2733';
  for (let i = 0; i < 4; i++) x.fillRect(16, 120 + i * 14, 96 - i * 18, 6);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function instanced(geo, mat, items, castShadow = true) {
  const mesh = new THREE.InstancedMesh(geo, mat, Math.max(items.length, 1));
  mesh.count = items.length;
  const m = new THREE.Matrix4(),
    q = new THREE.Quaternion(),
    one = new THREE.Vector3(1, 1, 1);
  items.forEach(([x, y, z, heading], i) => {
    q.setFromAxisAngle(UP, heading);
    m.compose(toModel(x, y, z), q, one);
    mesh.setMatrixAt(i, m);
  });
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  return mesh;
}

export function buildBusStops(stops) {
  const byKind = [[], [], [], []];
  for (const s of stops || []) byKind[s.length > 4 ? s[4] : 2].push(s);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.15 });
  const metalMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.55 });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0xc9d6dc,
    roughness: 0.08,
    metalness: 0.1,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
  });
  const adMat = new THREE.MeshStandardMaterial({
    map: adTexture(),
    roughness: 0.3,
    emissive: 0xffffff,
    emissiveMap: null,
    emissiveIntensity: 0.0,
  });
  adMat.emissiveMap = adMat.map;
  const wood = [[], [], []];
  for (const s of byKind[1]) {
    const asturias = Math.hypot(s[0] - 147.58, s[1] - 353.43) < 0.25;
    const solano = Math.hypot(s[0] + 81.99, s[1] - 219.28) < 0.25;
    wood[asturias ? 2 : solano ? 0 : 1].push(s);
  }
  const metal = [...byKind[2], ...byKind[3]];
  const meshes = [
    instanced(mergeGeometries(signPole(0, 0)), metalMat, byKind[0]),
    instanced(mergeGeometries([woodenShelter([0.16, 0.3, 0.22]), ...signPole(1.0, 2.1)]), mat, wood[0]),
    instanced(mergeGeometries([woodenShelter([0.3, 0.19, 0.11]), ...signPole(1.0, 2.1)]), mat, wood[1]),
    instanced(
      mergeGeometries([woodenShelter([0.28, 0.32, 0.21], true), ...signPole(0.92, 2.1)]),
      mat,
      wood[2]
    ),
    instanced(mergeGeometries([metalShelter(false), ...signPole(1.0, -2.3)]), metalMat, byKind[2]),
    instanced(mergeGeometries([metalShelter(true), ...signPole(1.0, -2.3)]), metalMat, byKind[3]),
    instanced(glassPane(), glassMat, metal, false),
    instanced(adFaces(), adMat, byKind[3], false),
  ].filter((m) => m.count > 0);
  console.info(
    '[busstops] pole',
    byKind[0].length,
    'wooden',
    byKind[1].length,
    'metal',
    byKind[2].length,
    'with ad',
    byKind[3].length
  );
  return {
    meshes,
    setNight(f) {
      adMat.emissiveIntensity = 0.15 + 0.85 * f;
    },
  };
}
