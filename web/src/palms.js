import { animateCrown } from './canopy.js';
// Palms from the IM palm inventory (species and position), height from the LiDAR canopy model.
// Species: 0 Washingtonia robusta (tall slim trunk, small fan crown, dry-frond skirt), 1 Phoenix canariensis
// (thick trunk, big arching pinnate crown), 2 Trachycarpus fortunei (small fan palm), 3 Syagrus romanzoffiana
// (slender grey trunk, drooping feathery fronds), 4 Butia odorata (short, blue-green recurved fronds).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { toThree } from './world.js';

function frondTexture(fan) {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 256;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 64, 256);
  g.strokeStyle = '#ffffff';
  g.fillStyle = '#ffffff';
  if (fan) {
    // Keep the petiole solid below a pleated fan. The varying tip
    // lengths leave gaps at the rim instead of cutting through the stem.
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(32, 256);
    g.lineTo(32, 160);
    g.stroke();
    for (let i = 0; i < 22; i++) {
      const a = (i / 21 - 0.5) * 1.3;
      const tone = 176 + ((i * 31) % 80);
      g.strokeStyle = 'rgb(' + [tone, Math.min(255, tone + 9), tone - 12].join(',') + ')';
      g.lineWidth = 1.8 + ((i * 31) % 7) * 0.155;
      g.beginPath();
      g.moveTo(32, 176);
      const tip = 32 + Math.sin(a) * 54;
      const end = 176 - Math.cos(a) * (173 - ((i * 17) % 43));
      g.quadraticCurveTo(32 + Math.sin(a) * 24, 86, tip, end);
      g.lineTo(tip + ((i % 3) - 1) * 1.5, end + 9);
      g.stroke();
    }
  } else {
    // pinnate: rachis with leaflets on both sides
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(32, 256);
    g.lineTo(32, 0);
    g.stroke();
    for (let y = 250; y > 8; y -= 7) {
      const len = 30 * Math.min(1, (256 - y) / 60 + 0.2) * Math.min(1, y / 70 + 0.3);
      g.lineWidth = 1.6 + ((y * 13) % 11) * 0.116;
      g.beginPath();
      g.moveTo(32, y);
      g.quadraticCurveTo(18, y - 12, 32 - len, y - 7 - (y % 17));
      g.stroke();
      g.beginPath();
      g.moveTo(32, y);
      g.quadraticCurveTo(46, y - 12, 32 + len, y - 9 - (y % 14));
      g.stroke();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// One frond: a strip from the crown centre outward, rising then drooping (unit crown: length 1).
function frondGeometry(rise, droop, width, segments = 8) {
  const pos = [],
    uv = [],
    idx = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const x = t,
      y = rise * t - droop * t * t;
    // Fan palms have an exposed petiole, then a broad pleated blade.
    const spread =
      width > 0.6
        ? 0.12 + 0.96 * THREE.MathUtils.smoothstep(t, 0.15, 0.72)
        : Math.sin(Math.PI * (t * 0.93 + 0.05));
    const w = width * spread * 0.5;
    // Fold each side down from the central spine.
    const twist = w * 0.31 * Math.sin(4 * t + rise * 11);
    pos.push(x, y - 0.32 * w - twist, -w, x, y, 0, x, y - 0.32 * w + twist, w);
    uv.push(0, t, 0.5, t, 1, t);
    if (i < segments)
      for (let side = 0; side < 2; side++) {
        const k = i * 3 + side;
        idx.push(k, k + 1, k + 3, k + 1, k + 4, k + 3);
      }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// Crown of n fronds around the trunk top; heights and spreads in units of the crown radius.
function crownGeometry(n, rise, droop, width, tilt) {
  const parts = [];
  for (let i = 0; i < n; i++) {
    const a = i * 2.399963;
    const age = (i + 0.5) / n;
    const g = frondGeometry(
      rise * (0.8 + (0.4 * ((i * 37) % 10)) / 10),
      droop * (0.85 + (0.3 * ((i * 53) % 10)) / 10),
      width
    );
    g.scale(0.88 + 0.17 * age, 1, 1);
    g.rotateZ(1.08 - age * 1.69 + tilt * (Math.sin(i * 13) * 0.28));
    g.rotateY(a);
    const colors = [];
    for (let j = 0; j < g.attributes.position.count; j++) {
      const t = g.attributes.uv.getY(j);
      const tone = (0.61 + 0.39 * t) * (0.87 + (0.26 * ((i * 17) % 11)) / 10);
      const dry = THREE.MathUtils.smoothstep(age, 0.62, 0.99) * (0.5 + 0.5 * t);
      const fold = j % 3 === 1 ? 1.14 : 0.9;
      colors.push(
        tone * (1 + 0.18 * t + 0.85 * dry),
        tone * fold * (1 - 0.32 * dry),
        tone * (0.79 - 0.21 * dry)
      );
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    parts.push(g);
  }
  return mergeGeometries(parts);
}

const SPECIES = [
  // trunk radius (m), crown radius (m), fronds, rise, droop, width, fan, leaf color, trunk color, skirt
  {
    tr: 0.22,
    cr: 2.4,
    n: 22,
    rise: 0.55,
    droop: 0.9,
    width: 0.7,
    fan: true,
    leaf: 0x667f3c,
    trunk: 0x6b5a48,
    skirt: true,
  }, // Washingtonia: fuller, sun-lit crowns (Mapillary, Rambla)
  {
    tr: 0.42,
    cr: 4.2,
    n: 34,
    rise: 0.75,
    droop: 1.15,
    width: 0.45,
    fan: false,
    leaf: 0x3f6a2c,
    trunk: 0x7a6650,
    skirt: false,
  },
  {
    tr: 0.13,
    cr: 1.4,
    n: 14,
    rise: 0.4,
    droop: 0.6,
    width: 0.9,
    fan: true,
    leaf: 0x34552a,
    trunk: 0x4b3d30,
    skirt: true,
  },
  {
    tr: 0.16,
    cr: 3.0,
    n: 14,
    rise: 0.6,
    droop: 1.6,
    width: 0.5,
    fan: false,
    leaf: 0x3f6b30,
    trunk: 0x8d877c,
    skirt: false,
  },
  {
    tr: 0.3,
    cr: 2.2,
    n: 20,
    rise: 0.8,
    droop: 1.3,
    width: 0.45,
    fan: false,
    leaf: 0x6f8a78,
    trunk: 0x6e6457,
    skirt: false,
  },
];

// Ring scars on the shaft and hanging strands at the base of fan crowns.
// Small repeating maps shared by all species, with no extra draw calls.
function barkTexture(skirt) {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext('2d');
  for (let i = 0; i < 128; i++) {
    const u = (i * 83) % 127;
    const light = skirt ? 100 + u : 214 + (u % 41);
    ctx.fillStyle = 'rgb(' + [light, light, light].join(',') + ')';
    ctx.fillRect(i, 0, 1, skirt ? 144 + ((u * 31) % 112) : 256);
  }
  if (!skirt) {
    for (let row = 0; row < 12; row++) {
      const y = (row * 256) / 12;
      for (let i = 0; i < 128; i++) {
        const v = y + 3 * Math.sin((i * Math.PI) / 32 + row) + Math.sin((i * Math.PI) / 8);
        ctx.fillStyle = 'rgba(46,33,24,.6)';
        ctx.fillRect(i, v, 1, 2 + ((i * 13 + row) % 3));
        ctx.fillStyle = 'rgba(255,255,255,.5)';
        ctx.fillRect(i, v + 5, 1, 2);
      }
    }
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(skirt ? 3 : 1, skirt ? 1 : 5);
  return map;
}

export function buildPalms(palms) {
  if (!palms || !palms.length) return [];
  const out = [];
  const bark = barkTexture(false),
    dry = barkTexture(true);
  const tex = { fan: frondTexture(true), pin: frondTexture(false) };
  const m = new THREE.Matrix4(),
    q = new THREE.Quaternion(),
    s = new THREE.Vector3(),
    up = new THREE.Vector3(0, 1, 0);
  SPECIES.forEach((sp, k) => {
    const mine = palms.filter((p) => p[4] === k);
    if (!mine.length) return;
    // trunk: unit height, slightly flared base; scaled per palm to its height
    const trunkGeo = new THREE.CylinderGeometry(sp.tr * 0.85, sp.tr * 1.15, 1, 10, 4).translate(0, 0.5, 0);
    // Keep the same triangle budget. Compress the bottom ring interval
    // to put the root flare at the pavement, not halfway up the shaft.
    const shaft = trunkGeo.attributes.position;
    for (let i = 0; i < shaft.count; i++) {
      const h = shaft.getY(i),
        angle = Math.atan2(shaft.getZ(i), shaft.getX(i));
      const flare = h === 0 ? 1.44 + 0.13 * Math.cos(4 * angle + 0.4) : 1;
      shaft.setXYZ(i, shaft.getX(i) * flare, h === 0.25 ? 0.055 : h, shaft.getZ(i) * flare);
    }
    trunkGeo.computeVertexNormals();
    const trunk = new THREE.InstancedMesh(
      trunkGeo,
      new THREE.MeshStandardMaterial({ color: sp.trunk, map: bark, roughness: 0.95 }),
      mine.length
    );
    const crownGeo = crownGeometry(sp.n, sp.rise, sp.droop, sp.width, 0.5);
    const leafMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      color: sp.leaf,
      map: sp.fan ? tex.fan : tex.pin,
      alphaTest: 0.34,
      side: THREE.DoubleSide,
      roughness: 0.75,
    });
    const crown = new THREE.InstancedMesh(crownGeo, leafMat, mine.length);
    trunk.name = 'palm-trunks';
    trunk.userData.rootRadius = sp.tr;
    crown.name = 'palm-crowns';
    animateCrown(crown);
    crown.userData.noAO = true;
    let skirt = null;
    if (sp.skirt) {
      // dry fronds hanging under the crown (Washingtonia "petticoat")
      const sg = new THREE.CylinderGeometry(sp.tr * 2.2, sp.tr * 2.7, 1, 12, 1, true).translate(0, -0.5, 0);
      const tips = sg.attributes.position;
      for (let j = 0; j < tips.count; j++) {
        const a = Math.atan2(tips.getZ(j), tips.getX(j));
        if (tips.getY(j) < -0.5) tips.setY(j, -0.83 + 0.16 * Math.sin(a * 5) + 0.12 * Math.cos(a * 3));
      }
      sg.computeVertexNormals();
      skirt = new THREE.InstancedMesh(
        sg,
        new THREE.MeshStandardMaterial({
          color: 0x93714b,
          map: dry,
          alphaTest: 0.5,
          roughness: 1,
          side: THREE.DoubleSide,
        }),
        mine.length
      );
    }
    mine.forEach(([x, y, z, h], i) => {
      const crownH = h - sp.cr * 0.25;
      const lean = (((i * 29) % 11) / 11 - 0.5) * 0.06;
      q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), lean);
      m.compose(toThree(x, y, z - 0.2), q, s.set(1, Math.max(crownH, 1) + 0.2, 1));
      trunk.setMatrixAt(i, m);
      // The crown must meet the top of the leaning shaft.
      const top = toThree(x, y, z - 0.2).add(new THREE.Vector3(0, crownH + 0.2, 0).applyQuaternion(q));
      q.setFromAxisAngle(up, (i * 2.399) % (Math.PI * 2));
      m.compose(top, q, s.set(sp.cr, sp.cr, sp.cr));
      crown.setMatrixAt(i, m);
      if (skirt) {
        m.compose(top, q, s.set(1, Math.min(crownH * 0.23, 2.5), 1));
        skirt.setMatrixAt(i, m);
      }
    });
    for (const mesh of [trunk, crown, skirt])
      if (mesh) {
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        out.push(mesh);
      }
  });
  console.info('[palms]', palms.length);
  return out;
}
