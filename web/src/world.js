// Static world: terrain, buildings with procedural facades, streets, sea, surrounding filler city.
import * as THREE from 'three';
import { Water } from 'three/addons/objects/Water.js';

// Local (x east, y north, z up) -> three.js (x, z, -y)
export const toThree = (x, y, z) => new THREE.Vector3(x, z, -y);

// ---------- procedural canvas textures ----------

function canvasTexture(size, draw, { repeat = 1, srgb = true } = {}) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function seededRandom(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

function speckle(ctx, size, n, rnd, colors, maxR = 1.5) {
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = colors[Math.floor(rnd() * colors.length)];
    ctx.globalAlpha = 0.25 + rnd() * 0.5;
    ctx.fillRect(rnd() * size, rnd() * size, 0.5 + rnd() * maxR, 0.5 + rnd() * maxR);
  }
  ctx.globalAlpha = 1;
}

export function makeAsphaltTexture() {
  const rnd = seededRandom(3);
  return canvasTexture(512, (ctx, s) => {
    ctx.fillStyle = '#4b4c4f';
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 40; i++) { // large tonal patches (repairs, wear)
      ctx.fillStyle = rnd() < 0.5 ? '#333436' : '#45464a';
      ctx.globalAlpha = 0.25;
      ctx.beginPath();
      ctx.arc(rnd() * s, rnd() * s, 20 + rnd() * 70, 0, Math.PI * 2);
      ctx.fill();
    }
    speckle(ctx, s, 26000, rnd, ['#55575a', '#2a2b2d', '#626468', '#202122']);
  });
}

export function makeSidewalkTexture() {
  const rnd = seededRandom(5);
  return canvasTexture(512, (ctx, s) => {
    const n = 8, t = s / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const g = 150 + Math.floor(rnd() * 22);
      ctx.fillStyle = `rgb(${g},${g - 3},${g - 9})`;
      ctx.fillRect(i * t, j * t, t, t);
    }
    speckle(ctx, s, 18000, rnd, ['#8d8a83', '#b9b5ad', '#77746e']);
    ctx.strokeStyle = 'rgba(70,68,64,0.8)';
    ctx.lineWidth = 2;
    for (let i = 0; i <= n; i++) {
      ctx.beginPath(); ctx.moveTo(i * t, 0); ctx.lineTo(i * t, s); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i * t); ctx.lineTo(s, i * t); ctx.stroke();
    }
  });
}

export function makeWaterNormalTexture() {
  // Tileable sum of integer-frequency waves -> normal map
  const size = 256, rnd = seededRandom(11);
  const waves = Array.from({ length: 14 }, () => {
    const k = 1 + Math.floor(rnd() * 7);
    const a = rnd() * Math.PI * 2;
    return { kx: Math.round(Math.cos(a) * k), ky: Math.round(Math.sin(a) * k) || 1, ph: rnd() * 6.28, amp: 1 / k };
  });
  const h = (x, y) => waves.reduce((acc, w) => acc + w.amp * Math.sin(2 * Math.PI * (w.kx * x + w.ky * y) / size + w.ph), 0);
  const tex = canvasTexture(size, (ctx, s) => {
    const img = ctx.createImageData(s, s);
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const dx = (h(x + 1, y) - h(x - 1, y)) * 2.2, dy = (h(x, y + 1) - h(x, y - 1)) * 2.2;
      const len = Math.hypot(dx, dy, 1);
      const k = (y * s + x) * 4;
      img.data[k] = (-dx / len * 0.5 + 0.5) * 255;
      img.data[k + 1] = (-dy / len * 0.5 + 0.5) * 255;
      img.data[k + 2] = (1 / len * 0.5 + 0.5) * 255;
      img.data[k + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  }, { srgb: false });
  return tex;
}

export function makeDetailTexture() {
  // grayscale grain centered on mid-grey: multiplied over the orthophoto to add close-up detail
  const rnd = seededRandom(13);
  return canvasTexture(512, (ctx, s) => {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 60; i++) {
      ctx.fillStyle = rnd() < 0.5 ? '#707070' : '#909090';
      ctx.globalAlpha = 0.35;
      ctx.beginPath(); ctx.arc(rnd() * s, rnd() * s, 10 + rnd() * 50, 0, Math.PI * 2); ctx.fill();
    }
    for (let i = 0; i < 9000; i++) { // grass-blade-like strokes
      const g = 70 + Math.floor(rnd() * 120);
      ctx.strokeStyle = `rgb(${g},${g},${g})`;
      ctx.globalAlpha = 0.5;
      ctx.lineWidth = 1;
      const x = rnd() * s, y = rnd() * s, a = -Math.PI / 2 + (rnd() - 0.5) * 1.2, l = 2 + rnd() * 6;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }, { srgb: false });
}

function addDetail(material, detail, repeat, strength = 1.0) {
  // ortho * grain (fading out with distance), plus a small saturation boost
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uDetail = { value: detail };
    shader.uniforms.uDetailRepeat = { value: new THREE.Vector2(repeat[0], repeat[1]) };
    shader.fragmentShader = 'uniform sampler2D uDetail;\nuniform vec2 uDetailRepeat;\n' + shader.fragmentShader.replace(
      '#include <map_fragment>',
      `#include <map_fragment>
      {
        float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        diffuseColor.rgb = max(mix(vec3(lum), diffuseColor.rgb, 1.18), 0.0);
        float d1 = texture2D(uDetail, vMapUv * uDetailRepeat).r;
        float d2 = texture2D(uDetail, vMapUv * uDetailRepeat * 0.137).r;
        float fade = clamp(1.0 - length(vViewPosition) / 220.0, 0.0, 1.0);
        diffuseColor.rgb *= mix(1.0, (d1 * 0.7 + d2 * 0.3) * 2.0, ${strength.toFixed(2)} * fade);
      }`);
  };
}

function loadTiled(name, srgb = true) {
  const t = new THREE.TextureLoader().load(`./textures/${name}_1k.jpg`, undefined, undefined,
    () => console.warn('[world] texture missing', name));
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Terrain: orthophoto for large-scale color; up close, green areas get real grass and the beach real sand,
// both tinted to the orthophoto so the big picture keeps its true colors.
function addGroundDetail(material, repeat) {
  const grass = loadTiled('leafy_grass_diff', false), sand = loadTiled('coast_sand_01_diff', false);
  const grain = makeDetailTexture();
  material.userData.uTime = { value: 0 };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uGrass: { value: grass }, uSand: { value: sand }, uGrain: { value: grain },
      uRepeat: { value: new THREE.Vector2(repeat[0], repeat[1]) }, uTime: material.userData.uTime });
    shader.vertexShader = 'varying vec3 vWP;\n' + shader.vertexShader.replace('#include <worldpos_vertex>',
      '#include <worldpos_vertex>\n vWP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = 'uniform sampler2D uGrass;\nuniform sampler2D uSand;\nuniform sampler2D uGrain;\nuniform vec2 uRepeat;\nuniform float uTime;\nvarying vec3 vWP;\n' +
      shader.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      {
        vec3 o = diffuseColor.rgb;
        float lum = dot(o, vec3(0.299, 0.587, 0.114));
        float fade = clamp(1.0 - length(vViewPosition) / 260.0, 0.0, 1.0);
        vec2 wuv = vMapUv * uRepeat;
        vec3 g = pow(texture2D(uGrass, wuv / 2.0).rgb, vec3(2.2));
        vec3 sd = pow(texture2D(uSand, wuv / 15.0).rgb, vec3(2.2));
        float gl = dot(g, vec3(0.299, 0.587, 0.114)), sl = dot(sd, vec3(0.299, 0.587, 0.114));
        float greenness = o.g - max(o.r, o.b);
        float grassMask = smoothstep(0.004, 0.03, greenness) * fade;
        float sandMask = smoothstep(0.02, 0.06, o.r - o.b) * smoothstep(0.08, 0.2, lum) * (1.0 - grassMask) * fade;
        vec3 grassCol = mix(o, g * (lum / max(gl, 0.02)) * vec3(0.95, 1.05, 0.9), 0.75);
        vec3 sandCol = sd * (lum / max(sl, 0.02));
        vec3 c = mix(o, grassCol, grassMask);
        c = mix(c, sandCol, sandMask * 0.8);
        float d1 = texture2D(uGrain, wuv / 2.5).r;
        c *= mix(1.0, d1 * 2.0, 0.35 * fade * (1.0 - grassMask));
        float l2 = dot(c, vec3(0.299, 0.587, 0.114));
        c = max(mix(vec3(l2), c, 1.12), 0.0);
        // shoreline: wet, darker sand just above the water and a moving foam line at the edge
        float wet = 1.0 - smoothstep(0.05, 0.9, vWP.y);
        c *= mix(1.0, 0.62, wet * step(-0.3, vWP.y));
        float wave = sin(vWP.x * 0.21 + vWP.z * 0.13 + uTime * 0.9) * 0.12 + sin(vWP.x * 0.05 - uTime * 0.35) * 0.08;
        float edge = vWP.y - (0.12 + wave);
        float foamN = texture2D(uGrain, vWP.xz * 0.08 + vec2(uTime * 0.02, 0.0)).r;
        float foam = (1.0 - smoothstep(0.0, 0.16, abs(edge))) * smoothstep(0.42, 0.6, foamN + 0.15);
        c = mix(c, vec3(0.85, 0.86, 0.84), foam * 0.85);
        diffuseColor.rgb = c;
      }`);
  };
}

// ---------- geometry helpers ----------

function worldUV(pos, size, scale = null) {
  // pos holds three.js coords (x, up, -north)
  const n = pos.length / 3, uv = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const x = pos[i * 3], north = -pos[i * 3 + 2];
    if (scale) { uv[i * 2] = x / scale; uv[i * 2 + 1] = north / scale; }
    else { uv[i * 2] = (x + size[0] / 2) / size[0]; uv[i * 2 + 1] = (north + size[1] / 2) / size[1]; }
  }
  return uv;
}

function localToThreeArray(src) {
  const out = new Float32Array(src.length);
  for (let i = 0; i < src.length; i += 3) {
    out[i] = src[i]; out[i + 1] = src[i + 2]; out[i + 2] = -src[i + 1];
  }
  return out;
}

function faceUp(posLocal, index) {
  // local coords are z-up: flip any triangle whose normal points down
  const idx = index.slice();
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const ux = posLocal[b] - posLocal[a], uy = posLocal[b + 1] - posLocal[a + 1];
    const vx = posLocal[c] - posLocal[a], vy = posLocal[c + 1] - posLocal[a + 1];
    if (ux * vy - uy * vx < 0) { const tmp = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = tmp; }
  }
  return idx;
}

function indexedGeometry(posLocal, index) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(localToThreeArray(posLocal), 3));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  return g;
}

// ---------- terrain ----------

export function buildTerrain(city, ground, ortho) {
  const { nx, ny, cell, sink } = city.grid;
  const [W, H] = city.size;
  const pos = new Float32Array(nx * ny * 3);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i;
    const x = -W / 2 + (i + 0.5) * cell, y = H / 2 - (j + 0.5) * cell;
    const z = ground.height[k] - ((ground.flags[k] & 1) ? sink : 0);
    pos.set([x, z, -y], k * 3);
  }
  const idx = new Uint32Array((nx - 1) * (ny - 1) * 6);
  let p = 0;
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
    idx[p++] = a; idx[p++] = c; idx[p++] = b; idx[p++] = b; idx[p++] = c; idx[p++] = d;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(worldUV(pos, city.size), 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ map: ortho, roughness: 0.95 });
  addGroundDetail(mat, [W, H]);
  const mesh = new THREE.Mesh(g, mat);
  mesh.receiveShadow = true;
  mesh.name = 'terrain';
  return mesh;
}

// Coarse ring around the demo area so the world doesn't end in a void.
// Northernmost sea latitude along the west and east borders, used to extend the coast outside the data.
export function coastLines(city, ground) {
  const [W, H] = city.size;
  const scan = (x) => { // shoreline: first land cell walking north from the southern border
    for (let y = -H / 2 + 1; y < H / 2; y += 2) if (ground.heightAt(x, y) >= -0.3) return y;
    return -H / 2 - 50;
  };
  return { west: scan(-W / 2 + 1), east: scan(W / 2 - 1) };
}

function isSeaOutside(city, coast, x, y) {
  const [W] = city.size;
  const t = THREE.MathUtils.clamp((x + W / 2) / W, 0, 1);
  return y < coast.west * (1 - t) + coast.east * t + 3;
}

export function buildSurroundings(city, ground) {
  const coast = coastLines(city, ground);
  console.info('[world] coast west/east y', coast.west.toFixed(0), coast.east.toFixed(0));
  const [W, H] = city.size;
  const ext = 2600, step = 40, n = Math.round(ext * 2 / step) + 1;
  const pos = new Float32Array(n * n * 3), col = new Float32Array(n * n * 3);
  const land = new THREE.Color(0x56664a), sand = new THREE.Color(0xc2b08c);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = -ext + i * step, y = -ext + j * step, k = (j * n + i) * 3;
    const inner = Math.abs(x) < W / 2 - 2 && Math.abs(y) < H / 2 - 2;
    const hb = ground.heightAt(x, y);
    const isSea = ground.inside(x, y) ? hb < -0.3 : isSeaOutside(city, coast, x, y);
    let z = inner ? -30 : (isSea ? -4 : Math.max(hb, 1.5) - 0.6);
    let beach = false;
    if (!inner && !isSea && !ground.inside(x, y)) { // ramp down to the shore instead of a cliff
      let d = 0;
      while (d < 120 && !isSeaOutside(city, coast, x, y - d)) d += 10;
      if (d < 120) { z = Math.min(z, -1 + (d / 120) * (z + 1)); beach = d < 40; }
    }
    pos.set([x, z, -y], k);
    const c = isSea || beach ? sand : land;
    col.set([c.r, c.g, c.b], k);
  }
  const idx = [];
  for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
    const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
  mesh.receiveShadow = true;
  return mesh;
}

// Dominant street-grid angle from wall directions (mod 90 degrees).
function dominantAngle(wallPos) {
  let sx = 0, sy = 0;
  for (let i = 0; i < wallPos.length; i += 9) {
    const dx = wallPos[i + 3] - wallPos[i], dy = wallPos[i + 4] - wallPos[i + 1];
    const len = Math.hypot(dx, dy);
    if (len < 0.5) continue;
    const a = Math.atan2(dy, dx) * 4;
    sx += Math.cos(a) * len; sy += Math.sin(a) * len;
  }
  return Math.atan2(sy, sx) / 4;
}

export function buildFillerCity(city, ground) {
  const [W, H] = city.size;
  const coast = coastLines(city, ground);
  const angle = dominantAngle(city.arrays.wall_pos);
  const rnd = seededRandom(21);
  const block = 86, ca = Math.cos(angle), sa = Math.sin(angle);
  const boxes = [];
  for (let gx = -16; gx <= 16; gx++) for (let gy = -16; gy <= 16; gy++) {
    for (let k = 0; k < 6; k++) {
      const u = gx * block + 10 + rnd() * (block - 30), v = gy * block + 10 + rnd() * (block - 30);
      const x = u * ca - v * sa, y = u * sa + v * ca;
      const dist = Math.hypot(x, y);
      if (dist > 1500) continue;
      if (Math.abs(x) < W / 2 + 25 && Math.abs(y) < H / 2 + 25) continue;
      const hb = Math.max(ground.heightAt(x, y), 1.5);
      if (isSeaOutside(city, coast, x, y - 120)) continue; // keep the rambla strip free
      const tall = rnd() < 0.08;
      boxes.push({ x, y, z: hb - 0.6, w: 12 + rnd() * 16, d: 12 + rnd() * 18,
        h: tall ? 28 + rnd() * 35 : 6 + rnd() * 12, shade: 0.5 + rnd() * 0.25 });
    }
  }
  const geo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const mat = new THREE.MeshStandardMaterial({ color: 0xe8dccb, roughness: 0.9 });
  const mesh = new THREE.InstancedMesh(geo, mat, boxes.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color();
  boxes.forEach((b, i) => {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), angle);
    m.compose(toThree(b.x, b.y, b.z), q, new THREE.Vector3(b.w, b.h, b.d));
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, c.setRGB(b.shade, b.shade * 0.97, b.shade * 0.92));
  });
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  console.info('[world] filler buildings', boxes.length, 'grid angle', (angle * 180 / Math.PI).toFixed(1));
  return mesh;
}

// ---------- buildings ----------

const FACADE_VERTEX = /* glsl */`
attribute float aU;
attribute vec4 aInfo;
varying float vU;
varying float vRel;
varying vec4 vInfo;
`;

const FACADE_FRAGMENT_PARS = /* glsl */`
uniform float uNight;
uniform sampler2D uBrick;
varying float vU;
varying float vRel;
varying vec4 vInfo;
float fHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float band(float x, float a, float b) {
  float w = max(fwidth(x), 1e-4);
  return smoothstep(a - w, a + w, x) * (1.0 - smoothstep(b - w, b + w, x));
}
vec3 facadePalette(float s, bool tower) {
  vec3 c;
  if (tower) {
    c = s < 0.33 ? vec3(0.86, 0.85, 0.82) : (s < 0.66 ? vec3(0.70, 0.71, 0.72) : vec3(0.80, 0.76, 0.68));
  } else if (s < 0.22) c = vec3(0.84, 0.80, 0.71);
  else if (s < 0.40) c = vec3(0.88, 0.87, 0.83);
  else if (s < 0.55) c = vec3(0.62, 0.42, 0.32);
  else if (s < 0.70) c = vec3(0.74, 0.66, 0.54);
  else if (s < 0.85) c = vec3(0.60, 0.61, 0.62);
  else c = vec3(0.80, 0.70, 0.58);
  return pow(c, vec3(2.2));
}
// Interior mapping: trace the view ray into a box room behind the window and shade the face it hits.
// cell: position inside the room front (0..1, 0..1); dims: room width, height, depth (m); r: ray in (along, up, into).
vec3 roomColor(vec2 cell, vec3 dims, vec3 r, float h) {
  vec3 d = r / dims;
  d.z = max(d.z, 1e-3);
  float tx = d.x > 0.0 ? (1.0 - cell.x) / max(d.x, 1e-4) : cell.x / max(-d.x, 1e-4);
  float ty = d.y > 0.0 ? (1.0 - cell.y) / max(d.y, 1e-4) : cell.y / max(-d.y, 1e-4);
  float tz = 1.0 / d.z;
  float t = min(min(tx, ty), tz);
  vec3 p = vec3(cell, 0.0) + d * t;
  vec3 wallC = mix(vec3(0.62, 0.58, 0.52), vec3(0.50, 0.56, 0.60), step(0.5, h)) * (0.8 + 0.4 * fract(h * 7.3));
  vec3 c;
  if (t == tz) c = wallC * (0.75 + 0.25 * p.y);                       // back wall
  else if (t == ty && d.y < 0.0) c = vec3(0.32, 0.22, 0.15) * (0.6 + 0.4 * p.z); // wooden floor
  else if (t == ty) c = vec3(0.85, 0.84, 0.80);                       // ceiling
  else c = wallC * 0.78;                                               // side walls
  if (t == tz && p.y < 0.45 && abs(p.x - 0.5) < 0.3 + 0.1 * fract(h * 3.1)) c *= 0.45; // furniture silhouette
  return c * mix(1.0, 0.5, clamp(p.z, 0.0, 1.0));
}
float facadeWin;
vec2 facadeCell;
vec3 facadeRoom;
float facadeShop;
float recess;
`;

const FACADE_FRAGMENT_MAIN = /* glsl */`
#include <metalnessmap_fragment>
{
  float seed = vInfo.z;
  bool tower = vInfo.w > 0.5;
  float topRel = vInfo.y;
  vec3 plaster = diffuseColor.rgb; // map sample (clay plaster), used as surface detail
  vec3 wallCol = facadePalette(seed, tower);
  float texFade = clamp(1.0 - length(vViewPosition) / 180.0, 0.0, 1.0);
  bool brick = !tower && seed >= 0.40 && seed < 0.55;
  if (brick) wallCol = mix(wallCol, pow(texture2D(uBrick, vMapUv).rgb, vec3(2.2)) * 0.95, texFade);
  else wallCol *= mix(1.0, dot(plaster, vec3(0.2126, 0.7152, 0.0722)) / 0.105, 0.5 * texFade); // luminance detail only
  float rel = vRel;
  facadeWin = 0.0; facadeShop = 0.0; recess = 1.0;
  float detail;
  // view ray in the wall's frame (view space): along the wall (+u), up, and into the building
  vec3 nV = normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0);
  vec3 upV = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
  vec3 tV = normalize(cross(upV, nV));
  vec3 rayV = normalize(-vViewPosition); // camera -> fragment (vViewPosition points back to the camera)
  vec3 rayW = vec3(dot(rayV, tV), dot(rayV, upV), dot(rayV, -nV));
  vec2 roomCell = vec2(0.0);
  vec3 roomDims = vec3(3.0);
  if (rel < 3.6) {
    float sp = 4.2;
    float x = vU / sp;
    facadeWin = band(fract(x), 0.10, 0.90) * band(rel, 0.25, 2.85);
    facadeCell = vec2(floor(x), -1.0);
    facadeShop = 1.0;
    roomCell = vec2(fract(x), clamp(rel / 3.6, 0.0, 1.0));
    roomDims = vec3(sp, 3.6, 6.0);
    detail = clamp(1.0 - fwidth(x) * 3.0, 0.0, 1.0);
    wallCol *= 0.72;
  } else {
    float fh = 3.0;
    float sp = tower ? 1.7 : 3.3;
    float r = (rel - 3.6) / fh, x = vU / sp;
    float wx = tower ? band(fract(x), 0.05, 0.95) : band(fract(x), 0.22, 0.78);
    float wy = tower ? band(fract(r), 0.14, 0.86) : band(fract(r), 0.26, 0.86);
    facadeWin = wx * wy * (1.0 - step(topRel - 1.1, rel));
    float fyv = fract(r);
    recess = tower ? 1.0 : 1.0 - smoothstep(0.66, 0.86, fyv);
    if (!tower) wallCol *= 1.0 + 0.18 * band(fyv, 0.20, 0.26) * wx; // window sill
    facadeCell = vec2(floor(x), floor(r));
    roomCell = vec2(fract(x), fract(r));
    roomDims = vec3(sp * (tower ? 2.0 : 1.0), fh, tower ? 5.0 : 4.0);
    if (tower) roomCell.x = fract(x * 0.5);
    detail = clamp(1.0 - max(fwidth(x), fwidth(r)) * 2.5, 0.0, 1.0);
    if (tower) wallCol *= 1.0 + 0.10 * band(fract(r), -0.1, 0.10);
  }
  float avgCov = facadeShop > 0.5 ? 0.6 : (vInfo.w > 0.5 ? 0.65 : 0.25);
  facadeWin = mix(avgCov * step(rel, topRel - 1.1), facadeWin, detail);
  wallCol *= mix(0.55, 1.0, smoothstep(0.0, 1.2, rel));
  wallCol *= 0.94 + 0.12 * fHash(vec2(floor(rel * 0.5), seed * 31.0));
  float h1 = fHash(facadeCell + seed * 97.0);
  facadeRoom = vec3(0.04);
  vec3 glass = vec3(0.025, 0.035, 0.045) * (0.7 + 0.6 * h1) * mix(0.45, 1.0, recess);
  if (detail > 0.05 && rayW.z > 0.0) {
    facadeRoom = roomColor(roomCell, roomDims, rayW, h1);
    if (facadeShop > 0.5) facadeRoom *= vec3(1.1, 1.05, 0.95);
    // rooms are darker than the street by day; fade to plain glass with distance
    glass = mix(glass, facadeRoom * 0.55 * mix(0.6, 1.0, recess), detail);
  }
  if (!tower && h1 > 0.72) glass = mix(glass, vec3(0.30, 0.27, 0.22) * 0.25, 0.6); // closed blinds
  diffuseColor.rgb = mix(wallCol, glass, facadeWin);
  float glassRough = tower ? 0.05 : 0.08;
  roughnessFactor = mix(0.88, glassRough, facadeWin);
  metalnessFactor = mix(0.0, tower ? 0.55 : 0.0, facadeWin);
#ifdef FACADE_DEBUG
  diffuseColor.rgb = vec3(mod(floor(vU), 2.0), mod(floor(rel), 2.0), 0.0) * 0.8 + 0.1; roughnessFactor = 1.0; metalnessFactor = 0.0;
#endif
}
`;

const FACADE_EMISSIVE = /* glsl */`
#include <emissivemap_fragment>
{
  float h2 = fHash(facadeCell * 1.37 + vInfo.z * 53.0);
  float litProb = facadeShop > 0.5 ? 0.5 : 0.26;
  float lit = step(1.0 - litProb, h2) * facadeWin * uNight;
  vec3 warm = mix(vec3(1.0, 0.72, 0.42), vec3(0.85, 0.9, 1.0), step(0.8, fHash(facadeCell + 7.0)));
  totalEmissiveRadiance += warm * lit * (0.15 + facadeRoom * 1.4) * (0.6 + 0.8 * fract(h2 * 13.0)) * (facadeShop > 0.5 ? 1.4 : 1.0);
}
`;

export function buildBuildings(city, ortho, uniforms) {
  const a = city.arrays;
  // Split roof triangles: steep ones (vertical steps between roof parts) get the facade material.
  const rp = a.roof_pos, ri = a.roof_idx;
  const flat = [], steep = [], steepU = [], steepB = [];
  for (let t = 0; t < ri.length; t += 3) {
    const [i0, i1, i2] = [ri[t], ri[t + 1], ri[t + 2]];
    const p0 = [rp[i0 * 3], rp[i0 * 3 + 1], rp[i0 * 3 + 2]], p1 = [rp[i1 * 3], rp[i1 * 3 + 1], rp[i1 * 3 + 2]], p2 = [rp[i2 * 3], rp[i2 * 3 + 1], rp[i2 * 3 + 2]];
    const e1 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]], e2 = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const len = Math.hypot(...n) || 1;
    if (Math.abs(n[2] / len) < 0.35) {
      const dl = Math.hypot(n[0], n[1]) || 1, dx = -n[1] / dl, dy = n[0] / dl;
      for (const p of [p0, p1, p2]) { steep.push(...p); steepU.push(p[0] * dx + p[1] * dy); steepB.push(a.roof_bld[i0]); }
    } else flat.push(...p0, ...p1, ...p2);
  }
  const roofPos = localToThreeArray(new Float32Array(flat));
  const roofsNI = new THREE.BufferGeometry();
  roofsNI.setAttribute('position', new THREE.BufferAttribute(roofPos, 3));
  roofsNI.setAttribute('uv', new THREE.BufferAttribute(worldUV(roofPos, city.size), 2));
  roofsNI.computeVertexNormals();
  const roofMat = new THREE.MeshStandardMaterial({ map: ortho, roughness: 0.9, color: 0xcfcfcf });
  addDetail(roofMat, loadTiled('gravel_concrete_diff', false), [city.size[0] / 2.1, city.size[1] / 2.1], 0.55);
  const roofMesh = new THREE.Mesh(roofsNI, roofMat);

  const wallLocal = new Float32Array(a.wall_pos.length + steep.length);
  wallLocal.set(a.wall_pos); wallLocal.set(steep, a.wall_pos.length);
  const wallU = new Float32Array(a.wall_u.length + steepU.length);
  wallU.set(a.wall_u); wallU.set(steepU, a.wall_u.length);
  const bld = [...a.wall_bld, ...steepB];
  const n = wallLocal.length / 3;
  const pos = localToThreeArray(wallLocal);
  const info = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const b = city.buildings[bld[i]];
    info[i * 4] = b[0]; info[i * 4 + 1] = b[1]; info[i * 4 + 2] = b[2]; info[i * 4 + 3] = b[3];
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const wallUv = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) { wallUv[i * 2] = wallU[i] / 2.0; wallUv[i * 2 + 1] = (pos[i * 3 + 1] - info[i * 4]) / 2.0; }
  g.setAttribute('uv', new THREE.BufferAttribute(wallUv, 2));
  g.setAttribute('aU', new THREE.BufferAttribute(wallU, 1));
  g.setAttribute('aInfo', new THREE.BufferAttribute(info, 4));
  g.computeVertexNormals();
  const wallMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, side: THREE.DoubleSide,
    map: loadTiled('clay_plaster_diff') });
  const brickTex = loadTiled('brick_wall_02_diff');
  if (location.search.includes('debug')) wallMat.defines = { FACADE_DEBUG: 1 };
  wallMat.onBeforeCompile = (shader) => {
    shader.uniforms.uNight = uniforms.uNight;
    shader.uniforms.uBrick = { value: brickTex };
    shader.vertexShader = FACADE_VERTEX + shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n vU = aU; vInfo = aInfo; vRel = position.y - aInfo.x;');
    shader.fragmentShader = FACADE_FRAGMENT_PARS + shader.fragmentShader
      .replace('#include <metalnessmap_fragment>', FACADE_FRAGMENT_MAIN)
      .replace('#include <emissivemap_fragment>', FACADE_EMISSIVE);
  };
  const wallMesh = new THREE.Mesh(g, wallMat);
  for (const m of [roofMesh, wallMesh]) { m.castShadow = true; m.receiveShadow = true; }
  console.info('[world] roof tris', flat.length / 9, 'steep->wall', steep.length / 9, 'wall tris', n / 3);
  return [roofMesh, wallMesh];
}

// ---------- streets ----------

// CC0 PBR set from Poly Haven (diffuse, OpenGL normal, roughness); falls back to the canvas texture if missing.
function pbrMaterial(name, fallback, { color = 0xffffff, normalScale = 1, neutral = null } = {}) {
  const mat = new THREE.MeshStandardMaterial({ map: fallback, roughness: 0.9, color });
  if (neutral) { // keep the texture's pattern but replace its hue/brightness with a target color (linear)
    const target = new THREE.Color(neutral);
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uNeutral = { value: target };
      shader.fragmentShader = 'uniform vec3 uNeutral;\n' + shader.fragmentShader.replace('#include <map_fragment>',
        '#include <map_fragment>\n diffuseColor.rgb = uNeutral * dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)) / 0.11;');
    };
  }
  const loader = new THREE.TextureLoader();
  const load = (kind, srgb, slot) => loader.load(`./textures/${name}_${kind}_1k.jpg`, (t) => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    mat[slot] = t;
    if (slot === 'roughnessMap') mat.roughness = 1;
    if (slot === 'normalMap') mat.normalScale.set(normalScale, normalScale);
    mat.needsUpdate = true;
  }, undefined, () => console.warn('[world] texture missing', name, kind));
  load('diff', true, 'map'); load('nor', false, 'normalMap'); load('rough', false, 'roughnessMap');
  return mat;
}

export function buildStreets(city) {
  const a = city.arrays;
  const asphalt = makeAsphaltTexture(), tiles = makeSidewalkTexture();
  const specs = [
    ['road', pbrMaterial('asphalt_02', asphalt, { color: 0xd8d8d8, normalScale: 0.8 }), 3.0],
    ['road_concrete', pbrMaterial('concrete_pavement', tiles, { color: 0xd2d0cb, normalScale: 0.8 }), 3.6],
    ['sidewalk', pbrMaterial('concrete_tiles', tiles, { neutral: 0x9d9a93 }), 1.85],
    ['curb', new THREE.MeshStandardMaterial({ color: 0x9a9893, roughness: 0.85 }), null],
  ];
  const meshes = specs.map(([key, mat, scale]) => {
    if (!a[`${key}_idx`]) return null;
    const posKey = key === 'road_concrete' ? 'road_pos' : `${key}_pos`;
    const g = indexedGeometry(a[posKey], key === 'curb' ? a[`${key}_idx`] : faceUp(a[posKey], a[`${key}_idx`]));
    if (scale) g.setAttribute('uv', new THREE.BufferAttribute(worldUV(g.attributes.position.array, city.size, scale), 2));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat);
    m.receiveShadow = true;
    m.name = key;
    return m;
  });
  return [...meshes.filter(Boolean), buildMarkings(city)].filter(Boolean);
}

// Road markings (zebra crossings, stop lines, center and lane lines) from the pipeline.
function buildMarkings(city) {
  const a = city.arrays;
  if (!a.mark_pos) return null;
  const n = a.mark_pos.length / 3;
  const col = new Float32Array(n * 3);
  const white = [0.86, 0.86, 0.84], yellow = [0.92, 0.72, 0.15];
  for (let i = 0; i < n; i++) col.set(a.mark_col[i] ? yellow : white, i * 3);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(localToThreeArray(a.mark_pos), 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const mesh = new THREE.Mesh(g, mat);
  mesh.receiveShadow = true;
  mesh.name = 'markings';
  console.info('[world] marking triangles', n / 3);
  return mesh;
}

// ---------- sea ----------

// Río de la Plata: planar reflections (Water addon) on high quality, a cheaper normal-mapped plane otherwise.
export function buildSea(quality = 'high') {
  if (quality === 'high') {
    const normals = new THREE.TextureLoader().load('./textures/waternormals.jpg');
    normals.wrapS = normals.wrapT = THREE.RepeatWrapping;
    const water = new Water(new THREE.PlaneGeometry(6000, 6000), {
      textureWidth: 1024, textureHeight: 1024, waterNormals: normals, sunDirection: new THREE.Vector3(0.3, 0.6, 0.3),
      sunColor: 0xfff2dd, waterColor: 0x2f4640, distortionScale: 2.2, fog: true, alpha: 1.0,
    });
    water.rotation.x = -Math.PI / 2;
    water.position.y = -0.05;
    water.material.uniforms.size.value = 3.0;
    water.userData.noAO = true;
    water.userData.update = (t, sunDir, sunColor) => {
      water.material.uniforms.time.value = t * 0.6;
      if (sunDir) water.material.uniforms.sunDirection.value.copy(sunDir);
      if (sunColor) water.material.uniforms.sunColor.value.copy(sunColor);
    };
    return water;
  }
  const normal = makeWaterNormalTexture();
  normal.repeat.set(600, 600);
  const mat = new THREE.MeshStandardMaterial({
    color: 0x2f4640, roughness: 0.12, metalness: 0.0, normalMap: normal,
    normalScale: new THREE.Vector2(0.12, 0.12), envMapIntensity: 1.1,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000).rotateX(-Math.PI / 2), mat);
  mesh.position.y = -0.05;
  mesh.receiveShadow = true;
  mesh.userData.update = (t) => { normal.offset.set(t * 0.004, t * 0.0025); };
  return mesh;
}

// ---------- clouds ----------

export function buildClouds() {
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false,
    uniforms: { uTime: { value: 0 }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSun: { value: new THREE.Color(1, 0.9, 0.8) }, uShade: { value: new THREE.Color(0.55, 0.6, 0.68) }, uOpacity: { value: 1 } },
    vertexShader: `varying vec2 vUv; varying float vDist;
      void main() { vUv = uv; vec4 wp = modelMatrix * vec4(position, 1.0); vDist = length(wp.xz - cameraPosition.xz);
        gl_Position = projectionMatrix * viewMatrix * wp; }`,
    fragmentShader: `uniform float uTime; uniform vec3 uSunDir; uniform vec3 uSun; uniform vec3 uShade; uniform float uOpacity; varying vec2 vUv; varying float vDist;
      float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
      float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int k = 0; k < 6; k++) { v += a * n(p); p = p * 2.03 + 7.1; a *= 0.5; } return v; }
      void main() {
        vec2 p = vUv * 9.0 + vec2(uTime * 0.004, uTime * 0.0015);
        float c = fbm(p);
        float cov = smoothstep(0.50, 0.80, c);
        // cheap self-shadowing: density a little toward the sun darkens the far side of each cloud
        vec2 toSun = normalize(vec2(uSunDir.x, -uSunDir.z) + 1e-4) * 0.09;
        float towards = fbm(p + toSun);
        float lit = clamp(0.55 + (c - towards) * 3.0, 0.0, 1.0);
        float silver = pow(1.0 - cov, 3.0) * 0.6; // thin edges glow
        vec3 col = mix(uShade, uSun, clamp(lit + silver, 0.0, 1.0));
        float edge = smoothstep(5200.0, 2500.0, vDist);
        gl_FragColor = vec4(col, cov * 0.85 * edge * uOpacity);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(11000, 11000).rotateX(-Math.PI / 2), mat);
  mesh.position.y = 900;
  mesh.renderOrder = -1;
  mesh.userData.material = mat;
  return mesh;
}

// ---------- tower balconies ----------

// Segments of each tower's outline, taken from its full-height wall triangles (local coords).
function towerOutlineSegments(city) {
  const a = city.arrays, segs = new Map();
  for (let t = 0; t < a.wall_bld.length; t += 3) {
    const b = city.buildings[a.wall_bld[t]];
    if (!b[3]) continue;
    const p = [0, 1, 2].map((k) => [a.wall_pos[(t + k) * 3], a.wall_pos[(t + k) * 3 + 1], a.wall_pos[(t + k) * 3 + 2]]);
    const zs = p.map((v) => v[2]);
    if (Math.max(...zs) - Math.min(...zs) < b[1] * 0.6) continue; // only walls spanning most of the tower height
    // the two vertices farthest apart in plan form the wall segment
    let best = null;
    for (const [i, j] of [[0, 1], [0, 2], [1, 2]]) {
      const d = Math.hypot(p[i][0] - p[j][0], p[i][1] - p[j][1]);
      if (!best || d > best.d) best = { d, i, j };
    }
    if (best.d < 2.5) continue;
    const e1 = [p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]], e2 = [p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]];
    const nx = e1[1] * e2[2] - e1[2] * e2[1], ny = e1[2] * e2[0] - e1[0] * e2[2];
    const nl = Math.hypot(nx, ny) || 1;
    const A = p[best.i], B = p[best.j];
    const key = [A[0], A[1], B[0], B[1]].map((v) => Math.round(v * 2)).sort().join(',') + ':' + a.wall_bld[t];
    if (!segs.has(key)) segs.set(key, { ax: A[0], ay: A[1], bx: B[0], by: B[1], nx: nx / nl, ny: ny / nl, b });
  }
  return [...segs.values()];
}

export function buildBalconies(city) {
  const segs = towerOutlineSegments(city);
  const slabs = [], DEPTH = 1.1, FLOOR = 3.0;
  for (const s of segs) {
    const len = Math.hypot(s.bx - s.ax, s.by - s.ay);
    const [base, height, seed] = s.b;
    // balconies mostly face the view (south/east/west); each tower gets its own pattern
    if (s.ny > 0.35 || len > 28) continue;
    const everyOther = seed > 0.5;
    for (let z = base + 3.6 + FLOOR, k = 0; z < base + height - 2.5; z += FLOOR, k++) {
      if (everyOther && k % 2) continue;
      slabs.push({ cx: (s.ax + s.bx) / 2 + s.nx * DEPTH / 2, cy: (s.ay + s.by) / 2 + s.ny * DEPTH / 2, z, len, angle: Math.atan2(s.nx, -s.ny) });
    }
  }
  const slabGeo = new THREE.BoxGeometry(1, 0.18, DEPTH);
  const railGeo = new THREE.BoxGeometry(1, 1.0, 0.04).translate(0, 0.59, DEPTH / 2 - 0.02);
  const slabMesh = new THREE.InstancedMesh(slabGeo, new THREE.MeshStandardMaterial({ color: 0xe8e6e1, roughness: 0.8 }), slabs.length);
  const railMesh = new THREE.InstancedMesh(railGeo, new THREE.MeshStandardMaterial({
    color: 0x6f8290, roughness: 0.15, metalness: 0.5, transparent: true, opacity: 0.6, depthWrite: false }), slabs.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  slabs.forEach((sl, i) => {
    q.setFromAxisAngle(up, sl.angle);
    m.compose(toThree(sl.cx, sl.cy, sl.z), q, new THREE.Vector3(Math.max(sl.len - 0.3, 0.5), 1, 1));
    slabMesh.setMatrixAt(i, m);
    railMesh.setMatrixAt(i, m);
  });
  slabMesh.castShadow = true; slabMesh.receiveShadow = true;
  railMesh.userData.noAO = true;
  const group = new THREE.Group();
  group.add(slabMesh, railMesh);
  console.info('[world] balcony segments', segs.length, 'slabs', slabs.length);
  return group;
}

// Scattered trees on the surrounding land so the outskirts don't read as bare slopes.
export function fillerTrees(city, ground) {
  const [W, H] = city.size;
  const coast = coastLines(city, ground);
  const rnd = seededRandom(77), out = [];
  for (let i = 0; i < 2600; i++) {
    const x = (rnd() - 0.5) * 1400, y = (rnd() - 0.5) * 1800;
    if (Math.abs(x) < W / 2 + 6 && Math.abs(y) < H / 2 + 6) continue;
    if (isSeaOutside(city, coast, x, y - 15)) continue;
    const h = 6 + rnd() * 8;
    out.push([x, y, Math.max(ground.heightAt(x, y), 1.5) - 0.6, h, 2.5 + rnd() * 2.5, 'default']);
  }
  return out;
}
