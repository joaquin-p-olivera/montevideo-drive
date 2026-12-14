// Street furniture: street-name signs (real names), PARE signs, rambla benches, bins and bike racks.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { toThree } from './world.js';

const UP = new THREE.Vector3(0, 1, 0);
const PLATE_W = 1.0, PLATE_H = 0.42, ROW_PX = 128, ATLAS_W = 1024;

// Montevideo nomenclature plates: the street type and titles go small on the first line
// ("Av. Mcal. Fco."), the name itself large on the second ("Solano López").
const PREFIX = { AV: 'Av.', BV: 'Bv.', RBLA: 'Rbla.', PSJE: 'Psje.', CALZ: 'Calz.', CIRC: 'Circ.', GRAL: 'Gral.',
  MCAL: 'Mcal.', ING: 'Ing.', DR: 'Dr.', CNEL: 'Cnel.', GDOR: 'Gdor.', PTE: 'Pte.', CAP: 'Cap.', TTE: 'Tte.', PROF: 'Prof.' };
const FIRST_NAMES = { FRANCISCO: 'Fco.', JOSE: 'José' };
const ACCENTS = { LOPEZ: 'López', ORDONEZ: 'Ordóñez', 'ORDOÑEZ': 'Ordóñez', REPUBLICA: 'República', PEREZ: 'Pérez',
  JOSE: 'José', GOMEZ: 'Gómez', MARTINEZ: 'Martínez', GONZALEZ: 'González', RODRIGUEZ: 'Rodríguez', FERNANDEZ: 'Fernández',
  SANCHEZ: 'Sánchez', DIAZ: 'Díaz', GARCIA: 'García', ALVAREZ: 'Álvarez', SUAREZ: 'Suárez', BOLIVAR: 'Bolívar',
  JOAQUIN: 'Joaquín', MARIA: 'María', RAMON: 'Ramón', SEBASTIAN: 'Sebastián', ANDRES: 'Andrés' };
const LOWER = new Set(['DE', 'DEL', 'LA', 'LAS', 'LOS', 'Y', 'E']);

function titleWord(word, i) {
  if (ACCENTS[word]) return ACCENTS[word];
  if (i > 0 && LOWER.has(word)) return word.toLowerCase();
  if (/^[A-Z]$/.test(word)) return word + '.';          // initials: JUAN M ESPINOSA -> Juan M. Espinosa
  if (/[0-9/]/.test(word)) return word;                   // 9, 11, S/D
  return word.charAt(0) + word.slice(1).toLowerCase();
}

export function plateLines(name) {
  const words = name.trim().split(/\s+/);
  const prefix = [];
  while (words.length > 1 && PREFIX[words[0]]) prefix.push(PREFIX[words.shift()]);
  if (prefix.length && words.length > 2 && FIRST_NAMES[words[0]]) prefix.push(FIRST_NAMES[words.shift()]);
  return { prefix: prefix.join(' '), main: words.map(titleWord).join(' ') };
}

function nameAtlas(names) {
  // one row per street name: white lettering on dark teal enamel with a thin white border
  const c = document.createElement('canvas');
  c.width = ATLAS_W;
  c.height = THREE.MathUtils.ceilPowerOfTwo(Math.max(names.length, 1) * ROW_PX);
  const ctx = c.getContext('2d');
  const fit = (text, weight, size, max) => {
    ctx.font = `${weight} ${size}px system-ui, sans-serif`;
    while (ctx.measureText(text).width > max && size > 14) { size -= 2; ctx.font = `${weight} ${size}px system-ui, sans-serif`; }
  };
  // The plate is ~2.4:1 but each row is 8:1; the shader maps only the centre of the row.
  const span = Math.round(ROW_PX * PLATE_W / PLATE_H), x0 = (ATLAS_W - span) / 2;
  names.forEach((name, i) => {
    const y = i * ROW_PX;
    ctx.fillStyle = '#1d5b5e';
    ctx.fillRect(0, y, ATLAS_W, ROW_PX);
    ctx.strokeStyle = '#e9efee';
    ctx.lineWidth = 4;
    ctx.strokeRect(x0 + 5, y + 5, span - 10, ROW_PX - 10);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    const { prefix, main } = plateLines(name);
    if (prefix) {
      fit(prefix, 600, 32, span - 40); ctx.fillText(prefix, ATLAS_W / 2, y + 46);
      fit(main, 700, 50, span - 34); ctx.fillText(main, ATLAS_W / 2, y + 103);
    } else {
      fit(main, 700, 52, span - 34); ctx.fillText(main, ATLAS_W / 2, y + 82);
    }
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return { texture: t, rows: c.height / ROW_PX, span: span / ATLAS_W };
}

function stopTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  for (let k = 0; k < 8; k++) {
    const a = Math.PI / 8 + (k * Math.PI) / 4;
    ctx.lineTo(64 + Math.cos(a) * 63, 64 + Math.sin(a) * 63);
  }
  ctx.fill();
  ctx.fillStyle = '#c4161c';
  ctx.beginPath();
  for (let k = 0; k < 8; k++) {
    const a = Math.PI / 8 + (k * Math.PI) / 4;
    ctx.lineTo(64 + Math.cos(a) * 57, 64 + Math.sin(a) * 57);
  }
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 38px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('PARE', 64, 66);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function place(mesh, items, fn) {
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1);
  items.forEach((it, i) => {
    const [x, y, z, heading] = fn(it);
    q.setFromAxisAngle(UP, heading);
    m.compose(toThree(x, y, z), q, one);
    mesh.setMatrixAt(i, m);
  });
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

// Plates are instanced; each instance picks its atlas row through an instanced attribute.
function namePlates(signs, atlas, rowOf) {
  const plates = [];
  for (const s of signs) {
    plates.push({ x: s.x, y: s.y, z: s.z, h: s.ha, row: rowOf(s.a), up: 2.87 });
    plates.push({ x: s.x, y: s.y, z: s.z, h: s.hb, row: rowOf(s.b), up: 2.43 });
  }
  const geo = new THREE.BoxGeometry(PLATE_W, PLATE_H, 0.03);
  const rows = new Float32Array(plates.length);
  plates.forEach((p, i) => { rows[i] = p.row; });
  geo.setAttribute('aRow', new THREE.InstancedBufferAttribute(rows, 1));
  const mat = new THREE.MeshStandardMaterial({ map: atlas.texture, roughness: 0.5 });
  const nRows = atlas.rows;
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = 'attribute float aRow;\n' + shader.vertexShader.replace('#include <uv_vertex>',
      `#include <uv_vertex>
      vMapUv = vec2(0.5 + (uv.x - 0.5) * ${atlas.span.toFixed(4)}, 1.0 - (aRow + 1.0 - uv.y) / ${nRows.toFixed(1)});`);
  };
  mat.customProgramCacheKey = () => `name-plates-${nRows}`;
  const mesh = new THREE.InstancedMesh(geo, mat, plates.length);
  // a plate runs along its street; box local X is its length, so heading = street direction
  return place(mesh, plates, (p) => [p.x, p.y, p.z + p.up, p.h]);
}

export function buildFurniture(furniture) {
  const f = furniture || {};
  const meshes = [];
  const metal = new THREE.MeshStandardMaterial({ color: 0x3b4046, roughness: 0.5, metalness: 0.6 });
  const signs = f.names || [], stops = f.stops || [], benches = f.benches || [], bins = f.bins || [], racks = f.racks || [];

  if (signs.length) {
    const names = [...new Set(signs.flatMap((s) => [s.a, s.b]))];
    const atlas = nameAtlas(names);
    const rowOf = (n) => names.indexOf(n);
    meshes.push(place(new THREE.InstancedMesh(new THREE.CylinderGeometry(0.04, 0.05, 2.22, 8).translate(0, 1.11, 0), metal, signs.length),
      signs, (s) => [s.x, s.y, s.z, 0]));
    meshes.push(namePlates(signs, atlas, rowOf));
  }
  if (stops.length) {
    meshes.push(place(new THREE.InstancedMesh(new THREE.CylinderGeometry(0.035, 0.045, 2.3, 8).translate(0, 1.15, 0), metal, stops.length),
      stops, (s) => [s.x, s.y, s.z, s.heading]));
    // octagon face looks along local +Z; turn it to face incoming traffic (heading is their direction of travel reversed)
    const face = new THREE.CircleGeometry(0.33, 8).rotateZ(Math.PI / 8).translate(0, 2.25, 0.05);
    face.rotateY(Math.PI / 2);
    const faceMat = new THREE.MeshStandardMaterial({ map: stopTexture(), roughness: 0.45, side: THREE.DoubleSide });
    meshes.push(place(new THREE.InstancedMesh(face, faceMat, stops.length), stops, (s) => [s.x, s.y, s.z, s.heading + Math.PI]));
  }
  if (benches.length) {
    const wood = new THREE.MeshStandardMaterial({ color: 0x8a6142, roughness: 0.8 });
    const slats = mergeGeometries([0, 1, 2].map((k) => new THREE.BoxGeometry(0.12, 0.04, 1.7).translate(-0.2 + k * 0.17, 0.45, 0))
      .concat([0, 1].map((k) => new THREE.BoxGeometry(0.035, 0.12, 1.7).translate(-0.33, 0.62 + k * 0.17, 0).rotateZ(0))));
    const legs = mergeGeometries([-0.7, 0.7].map((z) => new THREE.BoxGeometry(0.5, 0.45, 0.06).translate(-0.05, 0.225, z)));
    // bench faces local +X (the view): heading points from the walkway toward the sea side
    meshes.push(place(new THREE.InstancedMesh(slats, wood, benches.length), benches, (b) => [b.x, b.y, b.z, b.heading]));
    meshes.push(place(new THREE.InstancedMesh(legs, metal, benches.length), benches, (b) => [b.x, b.y, b.z, b.heading]));
  }
  if (bins.length) {
    const binGeo = mergeGeometries([
      new THREE.CylinderGeometry(0.22, 0.2, 0.75, 12).translate(0, 0.55, 0),
      new THREE.CylinderGeometry(0.03, 0.03, 0.9, 6).translate(0, 0.45, -0.25),
    ].map((g) => g.toNonIndexed()));
    meshes.push(place(new THREE.InstancedMesh(binGeo, new THREE.MeshStandardMaterial({ color: 0x2f5d3a, roughness: 0.6, metalness: 0.3 }), bins.length),
      bins, (b) => [b.x, b.y, b.z, 0]));
  }
  if (racks.length) {
    const hoop = new THREE.TorusGeometry(0.4, 0.025, 6, 16, Math.PI).translate(0, 0.35, 0);
    const rack = mergeGeometries([-0.9, -0.3, 0.3, 0.9].map((x) => hoop.clone().translate(x, 0, 0)));
    meshes.push(place(new THREE.InstancedMesh(rack, metal, racks.length), racks, (r) => [r.x, r.y, r.z, 0]));
  }
  console.info('[furniture] name signs', signs.length, 'pare', stops.length, 'benches', benches.length, 'bins', bins.length);
  return meshes;
}

// Raised median curbs between carriageways (the rambla's yellow-painted cantero), 0.18 m high.
export function buildMedians(medians, ground) {
  const pos = [];
  const H = 0.18;
  for (const ring of medians || []) {
    const pts = ring.slice(0, -1).map(([x, y]) => new THREE.Vector2(x, y));
    if (pts.length < 3) continue;
    const zs = pts.map((p) => ground.heightAt(p.x, p.y) + H);
    const tris = THREE.ShapeUtils.triangulateShape(pts, []);
    for (const t of tris) for (const k of t) pos.push(...toThree(pts[k].x, pts[k].y, zs[k]).toArray());
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      const za = zs[i], zb = zs[(i + 1) % pts.length];
      const A0 = toThree(a.x, a.y, za - H - 0.05), A1 = toThree(a.x, a.y, za), B0 = toThree(b.x, b.y, zb - H - 0.05), B1 = toThree(b.x, b.y, zb);
      pos.push(...A0.toArray(), ...B0.toArray(), ...B1.toArray(), ...A0.toArray(), ...B1.toArray(), ...A1.toArray());
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xd9b23a, roughness: 0.75, side: THREE.DoubleSide }));
  mesh.castShadow = true; mesh.receiveShadow = true;
  return mesh;
}

// Overhead street-lighting cables (IM lighting network), hung ~6.8 m up between supports with a slight sag.
export function buildCables(cables) {
  const pos = [];
  const H = 6.8;
  for (const line of cables || []) {
    for (let i = 1; i < line.length; i++) {
      const [ax, ay, az] = line[i - 1], [bx, by, bz] = line[i];
      const span = Math.hypot(bx - ax, by - ay);
      const n = Math.max(2, Math.ceil(span / 4));
      const sag = Math.min(0.012 * span, 0.9);
      let prev = null;
      for (let k = 0; k <= n; k++) {
        const t = k / n;
        const p = toThree(ax + (bx - ax) * t, ay + (by - ay) * t, az + (bz - az) * t + H - sag * 4 * t * (1 - t));
        if (prev) pos.push(prev.x, prev.y, prev.z, p.x, p.y, p.z);
        prev = p;
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const lines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x1a1a1a }));
  lines.userData.noAO = true;
  return lines;
}
