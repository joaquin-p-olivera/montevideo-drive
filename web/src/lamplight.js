// Street-lamp light for night scenes, baked into one top-down light map.
//
// The red channel holds how much lamp light reaches each point of the map (soft pools under every
// lamp head, added up). The green channel holds the ground height there, so a fragment knows how
// far above the street it is: walls get light on their lower floors only, roofs and treetops none.
// Every standard material in the scene samples the map once and adds the light to its emissive
// term, modulated by its own albedo, so asphalt, tiles, walls and cars are all lit consistently.
import * as THREE from 'three';
import { shopSpill } from './shop-spill.js';

const SIZE = 2048;
const DIRECT = 17; // radius of the original direct pool
const REACH = 38; // outer limit of scattered street light
const LAMP_COLOR = new THREE.Color(1.0, 0.86, 0.68); // warm-white LED (IM has replaced sodium lamps)

export const lampUniforms = {
  uLampMap: { value: null },
  uLampArea: { value: new THREE.Vector4() }, // x0, y0, width, height in local metres
  uLampHeight: { value: new THREE.Vector2() }, // min, range of the encoded ground height
  uLampColor: { value: LAMP_COLOR.clone().multiplyScalar(2.2) },
  uLampNight: { value: 0 },
};

// Accumulate the direct pool and a broad, weak skirt separately in RG.
// G is scratch space until we encode elevation. A single red value then
// drives the existing shader, without extra per-frame light samples.
export function lampProfile(distance) {
  const direct = Math.max(0, 1 - (distance / DIRECT) ** 2) * (1 + (distance / 8.5) ** 2) ** -1.5;
  const scattered = Math.max(0, 1 - (distance / REACH) ** 2) ** 2;
  return [Math.round(170 * direct), Math.round(29 * scattered)];
}

export function lampLevel(direct, scattered) {
  // Only fill the gaps. Do not increase the peak under a lamp or let
  // several distant lamps make an intersection as bright as a lamp head.
  return Math.round(direct + Math.min(scattered, 42) * Math.max(0, 1 - direct / 84));
}

export function buildLampMap(heads, ground, openings = []) {
  const w = ground.w,
    h = ground.h;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.globalCompositeOperation = 'lighter';
  const sx = SIZE / w,
    sy = SIZE / h;
  // Pool profile: illuminance under a lamp 8.5 m up falls roughly like cos^3 of the incidence angle.
  const distances = [0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.9, 1].map((f) => f * DIRECT);
  const stops = distances.concat([21, 25, 29, 33, 36, REACH]).map((d) => {
    const [red, green] = lampProfile(d);
    return [d / REACH, `rgb(${red},${green},0)`];
  });
  for (const [x, y] of heads) {
    const px = (x + w / 2) * sx,
      py = (h / 2 - y) * sy;
    ctx.save();
    ctx.translate(px, py);
    ctx.scale(1, sy / sx);
    const r = REACH * sx;
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
    for (const [f, c] of stops) g.addColorStop(f, c);
    ctx.fillStyle = g;
    ctx.fillRect(-r, -r, 2 * r, 2 * r);
    ctx.restore();
  }
  // Ground height in the green channel (bilinear from the 2 m DTM).
  const img = ctx.getImageData(0, 0, SIZE, SIZE);
  let lo = Infinity,
    hi = -Infinity;
  for (const v of ground.height) {
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  const range = Math.max(1, hi - lo);
  for (let j = 0; j < SIZE; j++) {
    const y = h / 2 - (j + 0.5) / sy;
    for (let i = 0; i < SIZE; i++) {
      const x = (i + 0.5) / sx - w / 2;
      const k = (j * SIZE + i) * 4;
      img.data[k] = lampLevel(img.data[k], img.data[k + 1]);
      img.data[k + 3] = 0;
      img.data[k + 1] = Math.round((255 * (ground.heightAt(x, y) - lo)) / range);
    }
  }
  // Use raw channels so changing alpha cannot premultiply the lamp and
  // height data. The north-first raster is sampled directly, without flipY.
  const data = new Uint8Array(img.data.buffer);
  shopSpill(data, SIZE, SIZE, w, h, openings);
  const tex = new THREE.DataTexture(data, SIZE, SIZE);
  tex.needsUpdate = true;
  tex.colorSpace = THREE.NoColorSpace;
  tex.generateMipmaps = false;
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  lampUniforms.uLampMap.value = tex;
  lampUniforms.uLampArea.value.set(-w / 2, -h / 2, w, h);
  lampUniforms.uLampHeight.value.set(lo, range);
  return tex;
}

const VERTEX_DECL = 'varying vec3 vLampWorld;\nvarying float vLampUp;\n';
const VERTEX_BODY = `
  {
    vec4 lampP = vec4(transformed, 1.0);
    vec3 lampN = objectNormal;
    #ifdef USE_INSTANCING
      lampP = instanceMatrix * lampP;
      lampN = mat3(instanceMatrix) * lampN;
    #endif
    vLampWorld = (modelMatrix * lampP).xyz;
    vLampUp = normalize(mat3(modelMatrix) * lampN).y;
  }`;
const FRAGMENT_DECL = `varying vec3 vLampWorld;
varying float vLampUp;
uniform sampler2D uLampMap;
uniform vec4 uLampArea;
uniform vec2 uLampHeight;
uniform vec3 uLampColor;
uniform float uLampNight;
`;
const fragmentBody = (pavement) => `
  if (uLampNight > 0.001) {
    // three.js (x, y, z) is local (x, z, -y)
    vec2 lampUv = (vec2(vLampWorld.x, -vLampWorld.z) - uLampArea.xy) / uLampArea.zw;
    vec4 lampTexel = texture2D(uLampMap, vec2(lampUv.x,1.-lampUv.y));
    float lampAbove = vLampWorld.y - (uLampHeight.x + lampTexel.g * uLampHeight.y);
    // lower floors only; surfaces facing down (eaves, car bellies) stay dark
    float lampFall = 1.0 - smoothstep(2.0, 9.0, lampAbove);
    float lampFacing = clamp(0.55 + 0.45 * vLampUp, 0.0, 1.0) * smoothstep(-0.6, -0.2, vLampUp);
    float spillHeight = (1.-smoothstep(1.3,3.8,lampAbove)) * smoothstep(-1.,-.45,lampAbove);
    vec3 spill = lampTexel.b*vec3(1.,.55,.23)+lampTexel.a*vec3(.74,.83,1.);
    // Facing the luminous shop is different from being part of its own
    // surround. Keep bright render below bloom where spill peaks at the
    // window plane, without reducing the light on the sidewalk.
    float wallSpill = smoothstep(.16,.69,lampTexel.a+lampTexel.b);
    float shopFacing = mix(.58-.31*wallSpill,1.,max(vLampUp,0.));
    totalEmissiveRadiance += diffuseColor.rgb*spill*(1.42*spillHeight*shopFacing*uLampNight);
    ${
      pavement
        ? `
      // Broad wet highlights under the same openings and lamps as the
      // diffuse spill. Reuse the road film and existing atlas lookup.
      float grazing = 1.-clamp(roadEye.y,0.,1.);
      float sheen = (.04*uWet+.21*film)*grazing*grazing*max(vLampUp,0.);
      totalEmissiveRadiance += (spill+.27*uLampColor*lampTexel.r)*sheen*spillHeight*uLampNight;
    `
        : ''
    }
    // A weak return from the lit pavement reaches the opposite wall
    // and soffits above doorways. Base the hue on the actual lamp and
    // shop atlas, leaving road markings and unlit courtyards unchanged.
    float wallReturn=(1.-smoothstep(2.,6.8,lampAbove))*smoothstep(.1,1.3,lampAbove);
    wallReturn*=1.-smoothstep(.05,.8,vLampUp);
    wallReturn*=1.-smoothstep(.22,.77,lampTexel.r+lampTexel.a+lampTexel.b);
    vec3 indirect=min(vec3(.094),.143*lampTexel.r*uLampColor+.24*spill);
    totalEmissiveRadiance+=diffuseColor.rgb*indirect*wallReturn*uLampNight;
    float lampAmount = lampTexel.r * lampTexel.r * 1.8 + lampTexel.r * 0.35;
    totalEmissiveRadiance += diffuseColor.rgb * uLampColor * lampAmount * lampFall * lampFacing * uLampNight;
  }`;

// Patch every standard material in the scene (keeping existing onBeforeCompile hooks and keys).
export function attachLampLight(scene) {
  const seen = new Set();
  scene.traverse((o) => {
    const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of mats) {
      if (seen.has(m) || !(m.isMeshStandardMaterial || m.isMeshPhysicalMaterial || m.isMeshLambertMaterial))
        continue;
      if (m.userData.noLampLight) continue;
      seen.add(m);
      const prev = m.onBeforeCompile;
      const prevKey = prev ? prev.toString() : '';
      const hadKey =
        m.customProgramCacheKey !== THREE.Material.prototype.customProgramCacheKey
          ? m.customProgramCacheKey.bind(m)
          : null;
      m.onBeforeCompile = (shader, renderer) => {
        if (prev) prev.call(m, shader, renderer);
        if (!shader.fragmentShader.includes('#include <emissivemap_fragment>')) return;
        Object.assign(shader.uniforms, lampUniforms);
        shader.vertexShader =
          VERTEX_DECL +
          shader.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>' + VERTEX_BODY);
        shader.fragmentShader =
          FRAGMENT_DECL +
          shader.fragmentShader.replace(
            '#include <emissivemap_fragment>',
            '#include <emissivemap_fragment>' + fragmentBody(m.userData.pavement)
          );
      };
      m.customProgramCacheKey = () => (hadKey ? hadKey() : prevKey) + '|lamp-light';
      m.needsUpdate = true;
    }
  });
}
