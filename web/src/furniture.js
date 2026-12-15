import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
// Street furniture: street-name signs (real names), PARE signs, rambla benches, bins and bike racks.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { toThree } from './world.js';

const UP = new THREE.Vector3(0, 1, 0);
const PLATE_W = 1.38, PLATE_H = .51, ROW_PX = 192, ATLAS_W = 512;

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
  const words = name.toLowerCase().split(' ').map(w => w === 'de' ? w : w[0].toUpperCase()+w.slice(1));
  return words.length === 2 ? words : [words.join(' ')];
}

function nameAtlas(names) {
  const c = document.createElement('canvas');
  const scale = Math.min(1, Math.floor(4096 / names.length) / ROW_PX);
  c.width = Math.round(ATLAS_W * scale);
  c.height = Math.round(names.length * ROW_PX * scale);
  const ctx = c.getContext('2d');
  ctx.scale(c.width/ATLAS_W,scale);
  names.forEach((name, i) => {
    const y = i*ROW_PX;
    const lines = plateLines(name);
    // Mapillary 1403506297500113. Leave the sponsor band unbranded.
    const arrows = name === 'AV MCAL FRANCISCO SOLANO LOPEZ';
    ctx.fillStyle = '#132324';
    ctx.fillRect(0,y,ATLAS_W,ROW_PX);
    ctx.fillStyle = '#183c3b';
    ctx.fillRect(6,y+6,500,180);
    ctx.fillStyle = '#355857';
    ctx.fillRect(6,y+6,500,24);
    ctx.fillStyle = '#fdfdf5';
    if (arrows) {
      ctx.font = 'bold 86px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('→',69,y+99);
      ctx.fillText('←',69,y+157);
    }
    ctx.textAlign = arrows ? 'left' : 'center';
    ctx.textBaseline = 'middle';
    lines.forEach((line,k) => {
      const secondary = lines.length === 2 && k === 0;
      ctx.font = secondary ? 'bold 52px sans-serif' : 'bold 68px sans-serif';
      ctx.fillText(line,arrows ? 130 : 256,y+(lines.length === 1 ? 109 : k ? 139 : 76),arrows ? 360 : 468);
    });
    ctx.textBaseline = 'alphabetic';
  });
  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return {texture, rows:names.length};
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
    const pair = [[s.a,s.ha],[s.b,s.hb]].filter(([name]) => plateLines(name).length);
    pair.forEach(([name,h],i) => plates.push({
      x:s.x, y:s.y, z:s.z, h, row:rowOf(name), up: i ? 2.46 : 3.02,
    }));
  }
  const geo = new THREE.BoxGeometry(PLATE_W, PLATE_H, .085);
  // A box has four edge faces as well as the front and reverse. Sample
  // only the dark frame on those edges, never a stretched street label.
  const {uv,normal} = geo.attributes;
  for (let i=0; i<uv.count; i++) {
    if (Math.abs(normal.getZ(i)) < .5) uv.setXY(i,.005,.5);
  }
  const rows = new Float32Array(plates.length);
  plates.forEach((p, i) => { rows[i] = p.row; });
  geo.setAttribute('aRow', new THREE.InstancedBufferAttribute(rows, 1));
  const mat = new THREE.MeshStandardMaterial({ map: atlas.texture, roughness: 0.5 });
  const nRows = atlas.rows;
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = 'attribute float aRow;\n' + shader.vertexShader.replace('#include <uv_vertex>',
      `#include <uv_vertex>
      vMapUv = vec2(uv.x, 1.0 - (aRow + .985 - .97*uv.y) / ${nRows.toFixed(1)});`);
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
  const signs = (f.names || []).filter(s => plateLines(s.a).length || plateLines(s.b).length), stops = f.stops || [], benches = f.benches || [], bins = f.bins || [], racks = f.racks || [];

  if (signs.length) {
    const names = [...new Set(signs.flatMap((s) => [s.a, s.b]).filter(name => plateLines(name).length))];
    const atlas = nameAtlas(names);
    const rowOf = (n) => names.indexOf(n);
    meshes.push(place(new THREE.InstancedMesh(new THREE.CylinderGeometry(.034, .045, 3.18, 8).translate(0, 1.59, 0), metal, signs.length),
      signs, (s) => [s.x, s.y, s.z, 0]));
    meshes.push(namePlates(signs, atlas, rowOf));
  }
  if (stops.length) {
    meshes.push(place(new THREE.InstancedMesh(new THREE.CylinderGeometry(0.035, 0.045, 2.3, 8).translate(0, 1.15, 0), metal, stops.length),
      stops, (s) => [s.x, s.y, s.z, s.heading]));
    // Local +Z becomes +X. The export gives travel direction, so turn back toward drivers.
    const face = new THREE.CircleGeometry(0.33, 8).rotateZ(Math.PI / 8).translate(0, 2.25, 0.05);
    face.rotateY(Math.PI / 2);
    const faceMat = new THREE.MeshStandardMaterial({ map: stopTexture(), roughness: 0.45, side: THREE.DoubleSide });
    // Keep the octagon opaque from behind without mirroring the lettering.
    faceMat.onBeforeCompile = shader => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
        #include <map_fragment>
        if (!gl_FrontFacing) diffuseColor = vec4(.31,.33,.34,1.);
      `);
    };
    meshes.push(place(new THREE.InstancedMesh(face, faceMat, stops.length), stops, (s) => [s.x, s.y, s.z, s.heading + Math.PI]));
  }
  if (benches.length) {
    const wood = new THREE.MeshStandardMaterial({ color: 0x8a6142, roughness: 0.8 });
    wood.onBeforeCompile=shader=>{
      shader.vertexShader='varying vec3 board;\n'+shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\n board=position;');
      shader.fragmentShader='varying vec3 board;\n'+shader.fragmentShader.replace('#include <color_fragment>',`
        #include <color_fragment>
        float grain=(board.x+board.y)*315.+2.8*sin(board.z*8.+board.x*15.);
        float bands=sin(grain+1.4*sin(grain*.42));
        diffuseColor.rgb*=.94+.18*bands*(1.-smoothstep(.25,3.,fwidth(grain)));
        diffuseColor.rgb*=1.-.23*smoothstep(.69,.84,abs(board.z));
      `);
    };
    const slats = mergeGeometries([0, 1, 2].map((k) => new RoundedBoxGeometry(.12,.04,1.7,1,.009).translate(-0.2 + k * 0.17, 0.45, 0))
      .concat([0, 1].map((k) => new RoundedBoxGeometry(.035,.12,1.7,1,.009).translate(-0.33, 0.62 + k * 0.17, 0).rotateZ(0))));
    const legs = mergeGeometries([-0.7, 0.7].flatMap(z=>[
      new THREE.BoxGeometry(.52,.05,.06).translate(-.065,.405,z),
      new THREE.BoxGeometry(.045,.5,.06).translate(-.368,.61,z),
      ...[-.26,.14].map(x=>new THREE.BoxGeometry(.06,.39,.06).translate(x,.195,z)),
    ]));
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
