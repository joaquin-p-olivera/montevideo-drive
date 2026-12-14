// Street-lamp light for night scenes, baked into one top-down light map.
//
// The red channel holds how much lamp light reaches each point of the map (soft pools under every
// lamp head, added up). The green channel holds the ground height there, so a fragment knows how
// far above the street it is: walls get light on their lower floors only, roofs and treetops none.
// Every standard material in the scene samples the map once and adds the light to its emissive
// term, modulated by its own albedo, so asphalt, tiles, walls and cars are all lit consistently.
import * as THREE from 'three';

const SIZE = 2048;
const REACH = 17;                 // metres from the lamp head where the pool fades out
const LAMP_COLOR = new THREE.Color(1.0, 0.86, 0.68);   // warm-white LED (IM has replaced sodium lamps)

export const lampUniforms = {
  uLampMap: { value: null },
  uLampArea: { value: new THREE.Vector4() },   // x0, y0, width, height in local metres
  uLampHeight: { value: new THREE.Vector2() }, // min, range of the encoded ground height
  uLampColor: { value: LAMP_COLOR.clone().multiplyScalar(2.2) },
  uLampNight: { value: 0 },
};

export function buildLampMap(heads, ground) {
  const w = ground.w, h = ground.h;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.globalCompositeOperation = 'lighter';
  const sx = SIZE / w, sy = SIZE / h;
  // Pool profile: illuminance under a lamp 8.5 m up falls roughly like cos^3 of the incidence angle.
  const stops = [0, .15, .3, .45, .6, .75, .9, 1].map((f) => {
    const d = f * REACH, c = Math.pow(1 + (d / 8.5) ** 2, -1.5);
    return [f, c * (1 - f * f)];
  });
  for (const [x, y] of heads) {
    const px = (x + w / 2) * sx, py = (h / 2 - y) * sy;
    ctx.save();
    ctx.translate(px, py);
    ctx.scale(1, sy / sx);
    const r = REACH * sx;
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
    for (const [f, c] of stops) g.addColorStop(f, `rgba(${Math.round(170 * c)},0,0,1)`);
    ctx.fillStyle = g;
    ctx.fillRect(-r, -r, 2 * r, 2 * r);
    ctx.restore();
  }
  // Ground height in the green channel (bilinear from the 2 m DTM).
  const img = ctx.getImageData(0, 0, SIZE, SIZE);
  let lo = Infinity, hi = -Infinity;
  for (const v of ground.height) { if (v < lo) lo = v; if (v > hi) hi = v; }
  const range = Math.max(1, hi - lo);
  for (let j = 0; j < SIZE; j++) {
    const y = h / 2 - (j + 0.5) / sy;
    for (let i = 0; i < SIZE; i++) {
      const x = (i + 0.5) / sx - w / 2;
      img.data[(j * SIZE + i) * 4 + 1] = Math.round(255 * (ground.heightAt(x, y) - lo) / range);
    }
  }
  ctx.globalCompositeOperation = 'copy';
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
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
const FRAGMENT_BODY = `
  if (uLampNight > 0.001) {
    // three.js (x, y, z) is local (x, z, -y)
    vec2 lampUv = (vec2(vLampWorld.x, -vLampWorld.z) - uLampArea.xy) / uLampArea.zw;
    vec4 lampTexel = texture2D(uLampMap, lampUv);
    float lampAbove = vLampWorld.y - (uLampHeight.x + lampTexel.g * uLampHeight.y);
    // lower floors only; surfaces facing down (eaves, car bellies) stay dark
    float lampFall = 1.0 - smoothstep(2.0, 9.0, lampAbove);
    float lampFacing = clamp(0.55 + 0.45 * vLampUp, 0.0, 1.0) * smoothstep(-0.6, -0.2, vLampUp);
    float lampAmount = lampTexel.r * lampTexel.r * 1.8 + lampTexel.r * 0.35;
    totalEmissiveRadiance += diffuseColor.rgb * uLampColor * lampAmount * lampFall * lampFacing * uLampNight;
  }`;

// Patch every standard material in the scene (keeping existing onBeforeCompile hooks and keys).
export function attachLampLight(scene) {
  const seen = new Set();
  scene.traverse((o) => {
    const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of mats) {
      if (seen.has(m) || !(m.isMeshStandardMaterial || m.isMeshPhysicalMaterial || m.isMeshLambertMaterial)) continue;
      if (m.userData.noLampLight) continue;
      seen.add(m);
      const prev = m.onBeforeCompile;
      const prevKey = prev ? prev.toString() : '';
      const hadKey = m.customProgramCacheKey !== THREE.Material.prototype.customProgramCacheKey ? m.customProgramCacheKey.bind(m) : null;
      m.onBeforeCompile = (shader, renderer) => {
        if (prev) prev.call(m, shader, renderer);
        if (!shader.fragmentShader.includes('#include <emissivemap_fragment>')) return;
        Object.assign(shader.uniforms, lampUniforms);
        shader.vertexShader = VERTEX_DECL + shader.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>' + VERTEX_BODY);
        shader.fragmentShader = FRAGMENT_DECL + shader.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>' + FRAGMENT_BODY);
      };
      m.customProgramCacheKey = () => (hadKey ? hadKey() : prevKey) + '|lamp-light';
      m.needsUpdate = true;
    }
  });
}
