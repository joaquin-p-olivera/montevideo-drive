import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
// Street furniture: street-name signs (real names), PARE signs, rambla benches, bins and bike racks.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { toModel } from './model-space.js';

const UP = new THREE.Vector3(0, 1, 0);
const PLATE_W = 1.38,
  PLATE_H = 0.51,
  ROW_PX = 192,
  ATLAS_W = 512;

// Preserve the municipal keys. Display punctuation, accents and line breaks
// separately so they never affect matching with the street network.
const labels = new Map([
  ['AV MCAL FRANCISCO SOLANO LOPEZ', ['Av. Mcal. Fco.', 'Solano López']],
  ['AV GRAL RIVERA', ['Av. Gral.', 'Rivera']],
  ['BV JOSE BATLLE Y ORDOÑEZ', ['Bv. José', 'Batlle y Ordóñez']],
  ['RBLA REPUBLICA DE CHILE', ['Rambla', 'República de Chile']],
  ['AV ING JUANA PEREYRA', ['Av. Ing.', 'Juana Pereyra']],
  ['JUAN M ESPINOSA', ['Juan M.', 'Espinosa']],
  ['PSJE 11 DE AGOSTO', ['Psje.', '11 de Agosto']],
  ['AV COLOMBES', ['Av.', 'Colombes']],
  ['JOSE GESTAL', ['José', 'Gestal']],
  ['PEREZ GOMAR', ['Pérez Gomar']],
  ['AMSTERDAM', ['Ámsterdam']],
]);

export function plateLines(name) {
  if (!name || /S\/D|SIN DENOM/.test(name)) return [];
  if (labels.has(name)) return labels.get(name);
  const words = name
    .toLowerCase()
    .split(' ')
    .map((w) => (w === 'de' ? w : w[0].toUpperCase() + w.slice(1)));
  return words.length === 2 ? words : [words.join(' ')];
}

function nameAtlas(names) {
  const c = document.createElement('canvas');
  const scale = Math.min(1, Math.floor(4096 / names.length) / ROW_PX);
  c.width = Math.round(ATLAS_W * scale);
  c.height = Math.round(names.length * ROW_PX * scale);
  const ctx = c.getContext('2d');
  ctx.scale(c.width / ATLAS_W, scale);
  names.forEach((name, i) => {
    const y = i * ROW_PX;
    const lines = plateLines(name);
    // Mapillary 1403506297500113. Leave the sponsor band unbranded.
    const arrows = name === 'AV MCAL FRANCISCO SOLANO LOPEZ';
    ctx.fillStyle = '#132324';
    ctx.fillRect(0, y, ATLAS_W, ROW_PX);
    ctx.fillStyle = '#183c3b';
    ctx.fillRect(6, y + 6, 500, 180);
    ctx.fillStyle = '#355857';
    ctx.fillRect(6, y + 6, 500, 24);
    ctx.fillStyle = '#fdfdf5';
    if (arrows) {
      ctx.font = 'bold 86px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('→', 69, y + 99);
      ctx.fillText('←', 69, y + 157);
    }
    ctx.textAlign = arrows ? 'left' : 'center';
    ctx.textBaseline = 'middle';
    lines.forEach((line, k) => {
      const secondary = lines.length === 2 && k === 0;
      ctx.font = secondary ? 'bold 52px sans-serif' : 'bold 68px sans-serif';
      ctx.fillText(
        line,
        arrows ? 130 : 256,
        y + (lines.length === 1 ? 109 : k ? 139 : 76),
        arrows ? 360 : 468
      );
    });
    ctx.textBaseline = 'alphabetic';
  });
  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return { texture, rows: names.length };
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
  const m = new THREE.Matrix4(),
    q = new THREE.Quaternion(),
    one = new THREE.Vector3(1, 1, 1);
  items.forEach((it, i) => {
    const [x, y, z, heading] = fn(it);
    q.setFromAxisAngle(UP, heading);
    m.compose(toModel(x, y, z), q, one);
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
    const pair = [
      [s.a, s.ha],
      [s.b, s.hb],
    ].filter(([name]) => plateLines(name).length);
    pair.forEach(([name, h], i) =>
      plates.push({
        x: s.x,
        y: s.y,
        z: s.z,
        h,
        row: rowOf(name),
        up: i ? 2.46 : 3.02,
      })
    );
  }
  const geo = new THREE.BoxGeometry(PLATE_W, PLATE_H, 0.085);
  // A box has four edge faces as well as the front and reverse. Sample
  // only the dark frame on those edges, never a stretched street label.
  const { uv, normal } = geo.attributes;
  for (let i = 0; i < uv.count; i++) {
    if (Math.abs(normal.getZ(i)) < 0.5) uv.setXY(i, 0.005, 0.5);
  }
  const rows = new Float32Array(plates.length);
  plates.forEach((p, i) => {
    rows[i] = p.row;
  });
  geo.setAttribute('aRow', new THREE.InstancedBufferAttribute(rows, 1));
  const mat = new THREE.MeshStandardMaterial({ map: atlas.texture, roughness: 0.5 });
  const nRows = atlas.rows;
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'attribute float aRow;\n' +
      shader.vertexShader.replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
      vMapUv = vec2(uv.x, 1.0 - (aRow + .985 - .97*uv.y) / ${nRows.toFixed(1)});`
      );
  };
  mat.customProgramCacheKey = () => `name-plates-${nRows}`;
  const mesh = new THREE.InstancedMesh(geo, mat, plates.length);
  mesh.name = 'street-name-plates';
  // a plate runs along its street; box local X is its length, so heading = street direction
  return place(mesh, plates, (p) => [p.x, p.y, p.z + p.up, p.h]);
}

export function buildFurniture(furniture) {
  const f = furniture || {};
  const meshes = [];
  const metal = new THREE.MeshStandardMaterial({ color: 0x3b4046, roughness: 0.5, metalness: 0.6 });
  const signs = (f.names || []).filter((s) => plateLines(s.a).length || plateLines(s.b).length),
    stops = f.stops || [],
    benches = f.benches || [],
    bins = f.bins || [],
    racks = f.racks || [];

  if (signs.length) {
    const names = [...new Set(signs.flatMap((s) => [s.a, s.b]).filter((name) => plateLines(name).length))];
    const atlas = nameAtlas(names);
    const rowOf = (n) => names.indexOf(n);
    meshes.push(
      place(
        new THREE.InstancedMesh(
          new THREE.CylinderGeometry(0.034, 0.045, 3.18, 8).translate(0, 1.59, 0),
          metal,
          signs.length
        ),
        signs,
        (s) => [s.x, s.y, s.z, 0]
      )
    );
    meshes.push(namePlates(signs, atlas, rowOf));
  }
  if (stops.length) {
    meshes.push(
      place(
        new THREE.InstancedMesh(
          new THREE.CylinderGeometry(0.035, 0.045, 2.3, 8).translate(0, 1.15, 0),
          metal,
          stops.length
        ),
        stops,
        (s) => [s.x, s.y, s.z, s.heading]
      )
    );
    // Local +Z becomes +X. The export gives travel direction, so turn back toward drivers.
    const face = new THREE.CircleGeometry(0.33, 8).rotateZ(Math.PI / 8).translate(0, 2.25, 0.05);
    face.rotateY(Math.PI / 2);
    const faceMat = new THREE.MeshStandardMaterial({
      map: stopTexture(),
      roughness: 0.45,
      side: THREE.DoubleSide,
    });
    // Keep the octagon opaque from behind without mirroring the lettering.
    faceMat.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        `
        #include <map_fragment>
        if (!gl_FrontFacing) diffuseColor = vec4(.31,.33,.34,1.);
      `
      );
    };
    const plates = place(new THREE.InstancedMesh(face, faceMat, stops.length), stops, (s) => [
      s.x,
      s.y,
      s.z,
      s.heading + Math.PI,
    ]);
    plates.name = 'stop-plates';
    meshes.push(plates);
  }
  if (benches.length) {
    const wood = new THREE.MeshStandardMaterial({ color: 0x8a6142, roughness: 0.8 });
    wood.onBeforeCompile = (shader) => {
      shader.vertexShader =
        'varying vec3 board;\n' +
        shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n board=position;');
      shader.fragmentShader =
        'varying vec3 board;\n' +
        shader.fragmentShader.replace(
          '#include <color_fragment>',
          `
        #include <color_fragment>
        float grain=(board.x+board.y)*315.+2.8*sin(board.z*8.+board.x*15.);
        float bands=sin(grain+1.4*sin(grain*.42));
        diffuseColor.rgb*=.94+.18*bands*(1.-smoothstep(.25,3.,fwidth(grain)));
        diffuseColor.rgb*=1.-.23*smoothstep(.69,.84,abs(board.z));
      `
        );
    };
    const slats = mergeGeometries(
      [0, 1, 2]
        .map((k) => new RoundedBoxGeometry(0.12, 0.04, 1.7, 1, 0.009).translate(-0.2 + k * 0.17, 0.45, 0))
        .concat(
          [0, 1].map((k) =>
            new RoundedBoxGeometry(0.035, 0.12, 1.7, 1, 0.009).translate(-0.33, 0.62 + k * 0.17, 0).rotateZ(0)
          )
        )
    );
    const legs = mergeGeometries(
      [-0.7, 0.7].flatMap((z) => [
        new THREE.BoxGeometry(0.52, 0.05, 0.06).translate(-0.065, 0.405, z),
        new THREE.BoxGeometry(0.045, 0.5, 0.06).translate(-0.368, 0.61, z),
        ...[-0.26, 0.14].map((x) => new THREE.BoxGeometry(0.06, 0.39, 0.06).translate(x, 0.195, z)),
      ])
    );
    // bench faces local +X (the view): heading points from the walkway toward the sea side
    meshes.push(
      place(new THREE.InstancedMesh(slats, wood, benches.length), benches, (b) => [b.x, b.y, b.z, b.heading])
    );
    meshes.push(
      place(new THREE.InstancedMesh(legs, metal, benches.length), benches, (b) => [b.x, b.y, b.z, b.heading])
    );
  }
  if (bins.length) {
    const binGeo = mergeGeometries(
      [
        new THREE.CylinderGeometry(0.22, 0.2, 0.75, 12).translate(0, 0.55, 0),
        new THREE.CylinderGeometry(0.03, 0.03, 0.9, 6).translate(0, 0.45, -0.25),
      ].map((g) => g.toNonIndexed())
    );
    meshes.push(
      place(
        new THREE.InstancedMesh(
          binGeo,
          new THREE.MeshStandardMaterial({ color: 0x2f5d3a, roughness: 0.6, metalness: 0.3 }),
          bins.length
        ),
        bins,
        (b) => [b.x, b.y, b.z, 0]
      )
    );
  }
  if (racks.length) {
    const hoop = new THREE.TorusGeometry(0.4, 0.025, 6, 16, Math.PI).translate(0, 0.35, 0);
    const rack = mergeGeometries([-0.9, -0.3, 0.3, 0.9].map((x) => hoop.clone().translate(x, 0, 0)));
    meshes.push(place(new THREE.InstancedMesh(rack, metal, racks.length), racks, (r) => [r.x, r.y, r.z, 0]));
  }
  console.info(
    '[furniture] name signs',
    signs.length,
    'pare',
    stops.length,
    'benches',
    benches.length,
    'bins',
    bins.length
  );
  return meshes;
}

// Project joints along the principal axis of each run. Both sides of
// the irregular survey ring then meet the same seam, even at a bend.
function medianPaint() {
  const size = 128,
    data = new Uint8Array(size * size * 4);
  let seed = 719;
  for (let i = 0; i < size * size; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const grit = seed / 4294967296;
    const joint = i % size === 0;
    const tone = joint ? 0.33 : 0.82 + 0.18 * grit;
    const rgb = grit < 0.038 ? [130, 124, 100] : [213, 151, 22];
    data.set([...rgb.map((c) => c * tone), 255], 4 * i);
  }
  const map = new THREE.DataTexture(data, size, size);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.colorSpace = THREE.SRGBColorSpace;
  map.needsUpdate = true;
  return map;
}

export function buildMedians(medians, ground) {
  const positions = [],
    colors = [],
    uv = [];
  for (const ring of medians || []) {
    const pts = [];
    for (const [x, y] of ring) {
      const p = new THREE.Vector2(x, y);
      if (!pts.length || p.distanceTo(pts.at(-1)) > 0.04) pts.push(p);
    }
    if (pts.length && pts[0].distanceTo(pts.at(-1)) < 0.04) pts.pop();
    if (pts.length < 3) continue;
    if (THREE.ShapeUtils.isClockWise(pts)) pts.reverse();
    const n = pts.length;
    const axis = pts
      .reduce((a, b) => (a.distanceToSquared(pts[0]) > b.distanceToSquared(pts[0]) ? a : b))
      .clone()
      .sub(pts[0])
      .normalize();
    const profiles = pts.map((p, i) => {
      const u = p
        .clone()
        .sub(pts[(i + n - 1) % n])
        .normalize();
      const v = pts[(i + 1) % n].clone().sub(p).normalize();
      const inset = new THREE.Vector2(-u.y - v.y, u.x + v.x).multiplyScalar(1 / Math.max(0.85, 1 + u.dot(v)));
      const z = ground.heightAt(p.x, p.y);
      // Keep the surveyed footprint and 18 cm top, bevel inwards only.
      return [
        [0, -0.05, 0.26],
        [0, 0.125, 0.78],
        [0.016, 0.164, 1],
        [0.052, 0.18, 0.91],
      ].map(([d, h, tone]) => ({ p: p.clone().addScaledVector(inset, d), height: z + h, h, tone }));
    });
    function vertex({ p, height, h, tone }) {
      positions.push(p.x, height, -p.y);
      colors.push(tone, tone, tone);
      uv.push(axis.dot(p) / 1.18, (axis.cross(p) + h) / 0.72);
    }
    for (const tri of THREE.ShapeUtils.triangulateShape(
      profiles.map((r) => r[3].p),
      []
    )) {
      for (const k of tri) vertex(profiles[k][3]);
    }
    for (let i = 0; i < n; i++) {
      const a = profiles[i],
        b = profiles[(i + 1) % n];
      for (let k = 0; k < 3; k++) {
        vertex(a[k]);
        vertex(b[k]);
        vertex(b[k + 1]);
        vertex(a[k]);
        vertex(b[k + 1]);
        vertex(a[k + 1]);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(
    g,
    new THREE.MeshStandardMaterial({
      map: medianPaint(),
      vertexColors: true,
      roughness: 0.84,
      side: THREE.DoubleSide,
    })
  );
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

// Overhead street-lighting cables (IM lighting network), hung ~6.8 m up between supports with a slight sag.
export function buildCables(cables) {
  const pos = [];
  const H = 6.8;
  for (const line of cables || []) {
    for (let i = 1; i < line.length; i++) {
      const [ax, ay, az] = line[i - 1],
        [bx, by, bz] = line[i];
      const span = Math.hypot(bx - ax, by - ay);
      const n = Math.max(2, Math.ceil(span / 4));
      const sag = Math.min(0.012 * span, 0.9);
      let prev = null;
      for (let k = 0; k <= n; k++) {
        const t = k / n;
        const p = toModel(
          ax + (bx - ax) * t,
          ay + (by - ay) * t,
          az + (bz - az) * t + H - sag * 4 * t * (1 - t)
        );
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
