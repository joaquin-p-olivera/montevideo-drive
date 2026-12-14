// Procedural car bodies modelled on the usual Montevideo fleet (small hatchbacks and sedans, compact SUVs,
// pickups, small vans): a lofted, rounded body with tumblehome, glazing, pillars, bumpers, lights, plates,
// mirrors and wheels with rims. Output matches cars.js parts: paint (tinted per car), body, front, rear lights.
// Cars face +X, sit on y = 0, z is the lateral axis.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// L length, W width, H height, wb wheelbase, r wheel radius, sill (body bottom), belt (window line),
// hood (front deck height), deck (rear deck height), cab [rear, front] of the roof in units of L/2,
// shield/back: windshield and rear window run (m), bed: open cargo bed length (pickups), box: van body
export const CAR_TYPES = {
  hatch: { L: 3.95, W: 1.70, H: 1.47, wb: 2.50, r: 0.30, sill: 0.30, belt: 0.92, hood: 0.86, deck: 0.95, cab: [-0.88, 0.12], shield: 0.85, back: 0.28 },
  sedan: { L: 4.45, W: 1.74, H: 1.47, wb: 2.60, r: 0.31, sill: 0.30, belt: 0.93, hood: 0.86, deck: 0.98, cab: [-0.55, 0.15], shield: 0.85, back: 0.55 },
  suv: { L: 4.30, W: 1.79, H: 1.63, wb: 2.62, r: 0.34, sill: 0.42, belt: 1.05, hood: 1.0, deck: 1.07, cab: [-0.92, 0.15], shield: 0.75, back: 0.22 },
  pickup: { L: 5.30, W: 1.85, H: 1.80, wb: 3.08, r: 0.37, sill: 0.48, belt: 1.15, hood: 1.10, deck: 1.10, cab: [-0.25, 0.22], shield: 0.70, back: 0.05, bed: true },
  van: { L: 4.40, W: 1.76, H: 1.85, wb: 2.70, r: 0.31, sill: 0.34, belt: 1.05, hood: 0.98, deck: 1.80, cab: [-0.98, 0.42], shield: 0.55, back: 0.02, box: true },
};

const GLASS = [0.035, 0.045, 0.05];
const TRIM = [0.06, 0.06, 0.065];

function setColor(g, rgb) {
  const n = g.attributes.position.count, c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.set(rgb, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}

function clean(g) {
  const out = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(out.attributes)) if (!['position', 'normal', 'color'].includes(k)) out.deleteAttribute(k);
  return out;
}

// Top of the body along x (m): hood, windshield, roof, rear window, deck.
function topProfile(t, x) {
  const hl = t.L / 2;
  const xr = t.cab[0] * hl, xf = t.cab[1] * hl;   // roof extent
  const roof = t.H;
  if (t.box) {
    if (x > xf + t.shield) return t.hood + (roof - t.hood) * 0.15 * Math.max(0, 1 - (x - xf - t.shield) / 0.6);
    if (x > xf) return roof - (roof - t.hood) * ((x - xf) / t.shield) ** 1.3;
    return roof - 0.05 * Math.max(0, (xr + 0.2 - x) / 0.2);
  }
  if (x >= xf + t.shield) {
    const s = (x - xf - t.shield) / Math.max(hl - xf - t.shield, 0.1);
    return t.hood - 0.1 * s * s;                       // hood dropping to the nose
  }
  if (x >= xf) return t.hood + (roof - t.hood) * (1 - ((x - xf) / t.shield) ** 1.15); // windshield
  if (x >= xr) return roof - 0.04 * ((x - (xr + xf) / 2) / ((xf - xr) / 2)) ** 2;      // roof
  if (x >= xr - t.back) return t.deck + (roof - t.deck) * (1 - ((xr - x) / t.back));  // rear window
  const s = (xr - t.back - x) / Math.max(hl + xr - t.back, 0.1);
  return t.deck - 0.08 * s * s;
}

function bodyGeometry(t) {
  const hl = t.L / 2, hw = t.W / 2;
  const NX = 44, NS = 36;
  const pos = [], col = [], idx = [];
  const xs = [];
  for (let i = 0; i <= NX; i++) {
    const u = i / NX;
    xs.push(-hl + t.L * (0.5 - 0.5 * Math.cos(Math.PI * u))); // denser at the ends
  }
  const xBpillar = (t.cab[0] * hl + t.cab[1] * hl) / 2 + 0.1;
  for (const x of xs) {
    const e = Math.abs(x) / hl;
    const plan = Math.pow(Math.max(1 - Math.pow(e, 7), 0), 0.25);       // rounded corners in plan
    const bot = t.sill + 0.12 * Math.pow(e, 6);
    let top = topProfile(t, x);
    if (t.bed && x < t.cab[0] * hl - t.back) top = Math.min(top, t.belt - 0.05); // pickup bed sides
    top = Math.max(top, bot + 0.05);
    const yc = (top + bot) / 2, hy = (top - bot) / 2;
    for (let k = 0; k < NS; k++) {
      const a = (k / NS) * Math.PI * 2;
      const c = Math.cos(a), s = Math.sin(a);
      const n = 5.0;
      const zz = Math.sign(c) * Math.pow(Math.abs(c), 2 / n);
      const yy = Math.sign(s) * Math.pow(Math.abs(s), 2 / n);
      let y = yc + hy * yy;
      // tumblehome: the cabin narrows toward the roof
      const above = Math.max(0, (y - t.belt) / Math.max(t.H - t.belt, 0.1));
      const w = hw * plan * (1 - (t.box ? 0.06 : 0.16) * above) * (1 - 0.06 * Math.max(0, (t.belt - y) / t.belt) ** 2);
      pos.push(x, y, w * zz);
      // glazing: above the belt line, below the roof skin, except pillars and the very top
      const roofLine = topProfile(t, x);
      let glass = y > t.belt + 0.03 && y < roofLine - 0.06;
      if (Math.abs(x - xBpillar) < 0.07 && Math.abs(zz) > 0.6) glass = false;               // B pillar
      if (t.box && x < t.cab[1] * hl - 0.3 && Math.abs(zz) > 0.6) glass = false;            // van: blind cargo sides
      if (t.bed && x < t.cab[0] * hl - t.back + 0.02) glass = false;
      const onShield = x > t.cab[1] * hl && x < t.cab[1] * hl + t.shield - 0.05;
      const onBack = !t.box && !t.bed && x < t.cab[0] * hl - 0.03 && x > t.cab[0] * hl - t.back + 0.03;
      if (yy > 0.97 && hy > 0.2 && !onShield && !onBack) glass = false; // roof skin
      col.push(...(glass ? GLASS : [1, 1, 1]));
    }
  }
  for (let i = 0; i < NX; i++) {
    for (let k = 0; k < NS; k++) {
      const a = i * NS + k, b = i * NS + (k + 1) % NS, c = (i + 1) * NS + k, d = (i + 1) * NS + (k + 1) % NS;
      idx.push(a, c, b, b, c, d);
    }
  }
  // end caps
  for (const [ring, flip] of [[0, true], [NX, false]]) {
    const base = pos.length / 3;
    let cx = 0, cy = 0;
    for (let k = 0; k < NS; k++) { cx += pos[(ring * NS + k) * 3]; cy += pos[(ring * NS + k) * 3 + 1]; }
    pos.push(cx / NS, cy / NS, 0); col.push(1, 1, 1);
    for (let k = 0; k < NS; k++) {
      const a = ring * NS + k, b = ring * NS + (k + 1) % NS;
      if (flip) idx.push(base, a, b); else idx.push(base, b, a);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g.toNonIndexed();
}

function wheel(t, x, side) {
  const tire = new THREE.CylinderGeometry(t.r, t.r, 0.21, 20).rotateX(Math.PI / 2);
  const rim = new THREE.CylinderGeometry(t.r * 0.6, t.r * 0.6, 0.22, 12).rotateX(Math.PI / 2);
  const z = side * (t.W / 2 - 0.16);
  tire.translate(x, t.r, z);
  rim.translate(x, t.r, z + side * 0.002);
  return [setColor(clean(tire), [0.02, 0.02, 0.02]), setColor(clean(rim), [0.55, 0.56, 0.58])];
}

function box(w, h, d, x, y, z, rgb) {
  return setColor(clean(new THREE.BoxGeometry(w, h, d).translate(x, y, z)), rgb);
}

export function buildCarModel(type) {
  const t = CAR_TYPES[type];
  const hl = t.L / 2, hw = t.W / 2;
  const paint = [bodyGeometry(t)];
  const body = [];
  const ax = t.wb / 2 + (t.box ? 0.05 : 0.0);
  for (const x of [ax - 0.08, -ax + 0.05]) for (const side of [1, -1]) body.push(...wheel(t, x, side));
  // wheel arch shadows and sills
  for (const x of [ax - 0.08, -ax + 0.05]) for (const side of [1, -1]) {
    body.push(box(t.r * 2.3, 0.1, 0.05, x, t.r * 2 + 0.02, side * (hw - 0.03), TRIM));
  }
  // bumpers, grille, plates
  const bumperY = t.sill + 0.12;
  body.push(box(0.16, 0.26, t.W * 0.92, hl - 0.04, bumperY, 0, [0.09, 0.09, 0.1]));
  body.push(box(0.16, 0.26, t.W * 0.92, -hl + 0.04, bumperY, 0, [0.09, 0.09, 0.1]));
  body.push(box(0.05, 0.16, t.W * 0.5, hl + 0.02, t.hood - 0.22, 0, [0.04, 0.04, 0.045]));
  body.push(box(0.02, 0.13, 0.4, hl + 0.05, bumperY, 0, [0.9, 0.9, 0.9]));
  body.push(box(0.02, 0.13, 0.4, -hl - 0.05, bumperY + 0.15, 0, [0.9, 0.9, 0.9]));
  // mirrors
  const mx = t.cab[1] * hl + 0.05;
  for (const side of [1, -1]) body.push(box(0.12, 0.12, 0.16, mx, t.belt + 0.08, side * (hw + 0.03), TRIM));
  if (t.bed) {
    // pickup bed floor and tailgate
    const x0 = -hl + 0.05, x1 = t.cab[0] * hl - t.back - 0.05;
    body.push(box(x1 - x0, 0.05, t.W * 0.86, (x0 + x1) / 2, t.belt - 0.45, 0, [0.07, 0.07, 0.07]));
  }
  // lights
  const front = [], rear = [];
  for (const side of [1, -1]) {
    front.push(box(0.06, 0.12, 0.32, hl - 0.03, t.hood - 0.12, side * (hw - 0.3), [0.95, 0.95, 0.9]));
    rear.push(box(0.06, t.box ? 0.5 : 0.14, 0.26, -hl + 0.02, (t.box ? t.belt : t.deck - 0.18), side * (hw - 0.22), [0.7, 0.05, 0.04]));
  }
  return {
    paint: mergeGeometries(paint),
    body: mergeGeometries(body),
    front: mergeGeometries(front),
    rear: mergeGeometries(rear),
  };
}
