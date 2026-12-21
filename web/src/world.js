import { masonryWeather } from './masonry.js';
import { cullSurface, cullTerrain } from './surface-cull.js';
import { staticSky } from './baked-sky.js';
import { duneCover, promenadeEdge } from './coastal-cover.js';
import { shoreField, seaGrid, coastalWater, scheduleSea, softenBeach } from './shore.js';
import { roadWear } from './road-wear.js';
import { pavementFinish } from './pavement.js';
import { balconySupport } from './balcony-support.js';
import { ramblaCorner } from './rambla-corner.js';
import { loadTiled } from './exterior.js';
// Static world: terrain, buildings with procedural facades, streets, sea, surrounding filler city.
import * as THREE from 'three';
import {
  FACADE_VERTEX,
  FACADE_VERTEX_MAIN,
  FACADE_FRAGMENT_PARS,
  FACADE_FRAGMENT_MAIN,
  FACADE_NORMAL,
  FACADE_EMISSIVE,
} from './facade.js';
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
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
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
    for (let i = 0; i < 40; i++) {
      // large tonal patches (repairs, wear)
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
    const n = 8,
      t = s / n;
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const g = 150 + Math.floor(rnd() * 22);
        ctx.fillStyle = `rgb(${g},${g - 3},${g - 9})`;
        ctx.fillRect(i * t, j * t, t, t);
      }
    speckle(ctx, s, 18000, rnd, ['#8d8a83', '#b9b5ad', '#77746e']);
    ctx.strokeStyle = 'rgba(70,68,64,0.8)';
    ctx.lineWidth = 2;
    for (let i = 0; i <= n; i++) {
      ctx.beginPath();
      ctx.moveTo(i * t, 0);
      ctx.lineTo(i * t, s);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i * t);
      ctx.lineTo(s, i * t);
      ctx.stroke();
    }
  });
}

export function makeWaterNormalTexture() {
  // Tileable sum of integer-frequency waves -> normal map
  const size = 256,
    rnd = seededRandom(11);
  const waves = Array.from({ length: 14 }, () => {
    const k = 1 + Math.floor(rnd() * 7);
    const a = rnd() * Math.PI * 2;
    return {
      kx: Math.round(Math.cos(a) * k),
      ky: Math.round(Math.sin(a) * k) || 1,
      ph: rnd() * 6.28,
      amp: 1 / k,
    };
  });
  const h = (x, y) =>
    waves.reduce((acc, w) => acc + w.amp * Math.sin((2 * Math.PI * (w.kx * x + w.ky * y)) / size + w.ph), 0);
  const tex = canvasTexture(
    size,
    (ctx, s) => {
      const img = ctx.createImageData(s, s);
      for (let y = 0; y < s; y++)
        for (let x = 0; x < s; x++) {
          const dx = (h(x + 1, y) - h(x - 1, y)) * 2.2,
            dy = (h(x, y + 1) - h(x, y - 1)) * 2.2;
          const len = Math.hypot(dx, dy, 1);
          const k = (y * s + x) * 4;
          img.data[k] = ((-dx / len) * 0.5 + 0.5) * 255;
          img.data[k + 1] = ((-dy / len) * 0.5 + 0.5) * 255;
          img.data[k + 2] = ((1 / len) * 0.5 + 0.5) * 255;
          img.data[k + 3] = 255;
        }
      ctx.putImageData(img, 0, 0);
    },
    { srgb: false }
  );
  return tex;
}

export function makeDetailTexture() {
  // grayscale grain centered on mid-grey: multiplied over the orthophoto to add close-up detail
  const rnd = seededRandom(13);
  return canvasTexture(
    512,
    (ctx, s) => {
      ctx.fillStyle = '#808080';
      ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < 60; i++) {
        ctx.fillStyle = rnd() < 0.5 ? '#707070' : '#909090';
        ctx.globalAlpha = 0.35;
        ctx.beginPath();
        ctx.arc(rnd() * s, rnd() * s, 10 + rnd() * 50, 0, Math.PI * 2);
        ctx.fill();
      }
      for (let i = 0; i < 9000; i++) {
        // grass-blade-like strokes
        const g = 70 + Math.floor(rnd() * 120);
        ctx.strokeStyle = `rgb(${g},${g},${g})`;
        ctx.globalAlpha = 0.5;
        ctx.lineWidth = 1;
        const x = rnd() * s,
          y = rnd() * s,
          a = -Math.PI / 2 + (rnd() - 0.5) * 1.2,
          l = 2 + rnd() * 6;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    },
    { srgb: false }
  );
}

function roofDetail(material, detail, repeat, strength = 1.0) {
  // ortho * grain (fading out with distance), plus a small saturation boost
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uDetail = { value: detail };
    shader.uniforms.uDetailRepeat = { value: new THREE.Vector2(repeat[0], repeat[1]) };
    shader.fragmentShader =
      'uniform sampler2D uDetail;\nuniform vec2 uDetailRepeat;\n' +
      shader.fragmentShader
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
      float roofGrain;
      {
        float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        diffuseColor.rgb = max(mix(vec3(lum), diffuseColor.rgb, 1.18), 0.0);
        float d1 = texture2D(uDetail, vMapUv * uDetailRepeat).r;
        roofGrain=d1;
        float d2 = texture2D(uDetail, vMapUv * uDetailRepeat * 0.137).r;
        float fade = clamp(1.0 - length(vViewPosition) / 220.0, 0.0, 1.0);
        diffuseColor.rgb *= mix(1.0, (d1 * 0.7 + d2 * 0.3) * 2.0, ${strength.toFixed(2)} * fade);
      }`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `
        #include <roughnessmap_fragment>
        roughnessFactor=clamp(.73+.3*roofGrain,.66,.98);
      `
        );
  };
}

// Terrain: orthophoto for large-scale color; up close, green areas get real grass and the beach real sand,
// both tinted to the orthophoto so the big picture keeps its true colors.
function addGroundDetail(material, repeat, contact) {
  const grass = loadTiled('leafy_grass_diff', false),
    sand = loadTiled('coast_sand_01_diff', false);
  const paving = loadTiled('concrete_pavement_diff', false);
  const grain = makeDetailTexture();
  material.userData.uTime = { value: 0 };
  material.onBeforeCompile = (shader) => {
    if (contact) {
      shader.uniforms.uContact = { value: contact };
      shader.fragmentShader = 'uniform sampler2D uContact;\n' + shader.fragmentShader;
    }
    Object.assign(shader.uniforms, {
      uGrass: { value: grass },
      uSand: { value: sand },
      uGrain: { value: grain },
      uPave: { value: paving },
      uRepeat: { value: new THREE.Vector2(repeat[0], repeat[1]) },
      uTime: material.userData.uTime,
    });
    shader.vertexShader =
      'attribute float aPaved; attribute vec2 aCoast;\nvarying float vPaved; varying vec2 vCoast;\nvarying vec3 vWP;\n' +
      shader.vertexShader.replace(
        '#include <worldpos_vertex>',
        '#include <worldpos_vertex>\n vWP = (modelMatrix * vec4(transformed, 1.0)).xyz;\n vPaved = aPaved; vCoast = aCoast;'
      );
    shader.fragmentShader =
      'varying float vPaved; varying vec2 vCoast;\nuniform sampler2D uPave;\nuniform sampler2D uGrass;\nuniform sampler2D uSand;\nuniform sampler2D uGrain;\nuniform vec2 uRepeat;\nuniform float uTime;\nvarying vec3 vWP;\n' +
      shader.fragmentShader.replace(
        '#include <map_fragment>',
        `#include <map_fragment>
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
        // hard ground (yards, lots, plazas): the photo carries cars and clutter, so near the camera use paving
        // with the photo's blurred, desaturated tone instead
        float near = 1.0 - smoothstep(40.0, 110.0, length(vViewPosition));
        vec3 blur = texture2D(map, vMapUv, 3.5).rgb;
        float bl = dot(blur, vec3(0.299, 0.587, 0.114));
        vec3 pv = pow(texture2D(uPave, wuv / 3.0).rgb, vec3(2.2));
        float pl = dot(pv, vec3(0.299, 0.587, 0.114));
        // Normalising each texel separately erased the scanned joints.
        // Restore metric detail relative to the tile's mean linear luma.
        vec3 slab = pv / max(pl,.02);
        ${
          contact
            ? `
        float joints = clamp(pl/.182,.34,1.54);
        slab *= mix(vec3(1.),vec3(.72,.84,1.)*joints,near);
        `
            : ''
        }
        vec3 paveCol = slab * mix(clamp(bl,.08,.45),.26,.65) * mix(vec3(1.),blur/max(bl,.01),.08);
        float hard = (1.0 - grassMask) * (1.0 - sandMask) * near * (1.0 - smoothstep(0.004, 0.02, greenness));
        c = mix(c, paveCol, hard * 0.95);
        // ground inside the paved mask that no road/sidewalk mesh covers (gaps in the IM sidewalk layer,
        // driveways, lots): plain grey paving, never the photo with its parked cars
        float pav = smoothstep(0.3, 0.9, vPaved) * (1.0 - smoothstep(0.004, 0.03, greenness));
        // levelled setbacks at the foot of facades (aPaved 2): paving even where the photo is green
        pav = max(pav, smoothstep(1.2, 1.8, vPaved));
        vec3 plain = slab * .26 * vec3(.98,.97,.95);
        c = mix(c, plain, pav * 0.95);
        // Colour alone misclassified dry vegetation as paving. Use the
        // mapped cover right through the gaps between individual blades.
        float cover = smoothstep(.06,.74,vCoast.x);
        float margin = vCoast.y/max(.01,vCoast.x);
        float tuft = clamp(2.6*(gl-.18)+.66*(sl-.25),-.68,.68);
        float turf = smoothstep(.1,.91,margin+tuft*margin*(1.-margin));
        float dry = smoothstep(-.012,.035,blur.r-blur.g);
        vec3 grassBase = mix(vec3(.088,.111,.036),vec3(.205,.165,.062),dry);
        vec3 lawnBase = grassBase*clamp(.62+.42*bl/.19,.65,1.38);
        lawnBase *= clamp(.48+.57*gl/.18,.54,1.68);
        vec3 beachBase = vec3(.56,.416,.257)*(.55+.92*sd);
        vec3 straw = mix(lawnBase,vec3(.265,.191,.074)*(.48+2.4*gl),.53);
        vec3 coastal = mix(beachBase,mix(straw,lawnBase,smoothstep(.24,.94,margin)),turf);
        c = mix(c,mix(o,coastal,smoothstep(0.,.63,fade)),cover);
        hard*=1.-cover;
        grassMask=mix(grassMask,turf,cover);
        // IM orthophoto: gardens and parallel concrete vehicle tracks
        // behind the landward walk on Rambla República de Chile. Work
        // in metres along the curb, preserving terrain and collision data.
        vec2 rel = vec2(vWP.x,-vWP.z)-vec2(-33.72234,116.12997);
        float t = dot(rel,vec2(.80540968,.59271852));
        float s = dot(rel,vec2(-.59271852,.80540968));
        float inland = s+.097*t+188.3;
        if (t>65. && t<125. && inland>0. && inland<13.5) {
          // The parcels run obliquely to the sidewalk.
          float lot = t+.09*inland;
          bool lawn = (lot>65.5 && lot<72.3) || (lot>75.6 && lot<80.3)
                   || (lot>92.1 && lot<94.8) || (lot>96.8 && lot<102.7)
                   || (lot>115.8 && lot<121.6);
          vec3 gardenTurf = vec3(.062,.088,.029)*clamp(gl/.21,.38,1.45);
          vec3 path = mix(plain,pv,.4)*vec3(.87,.82,.74);
          float apron = smoothstep(0.,.35,inland)*(1.-smoothstep(12.5,13.5,inland));
          c = mix(c,lawn ? gardenTurf : path,apron*fade*.9);
        }
        #ifdef GROUND_DEBUG
        c = vec3(hard, pav, grassMask);
        #endif
        float d1 = texture2D(uGrain, wuv / 2.5).r;
        c *= mix(1.0, d1 * 2.0, 0.35 * fade * (1.0 - grassMask));
        float l2 = dot(c, vec3(0.299, 0.587, 0.114));
        c = max(mix(vec3(l2), c, 1.12), 0.0);
        // Damp sand and thin, irregular uprush on the exposed beach.
        if (vWP.y<3. && pav<.1) {
          float grain=texture2D(uGrain,vWP.xz*.43).r;
          float wave=sin(dot(vWP.xz,vec2(.164,.281))+uTime*1.71)*.105
                    +sin(dot(vWP.xz,vec2(-.12,.37))+uTime*2.16)*.054;
          float spray=sin(dot(vWP.xz,vec2(.69,-.37))+uTime*.77);
          float edge=vWP.y-wave-.06+.26*(d1-.5)+.051*spray;
          float wet=1.-smoothstep(.28,.79,vWP.y+.08*grain-.28*wave);
          float beach=(1.-smoothstep(1.55,3.,vWP.y))*max(fade,.46);
          vec3 bed=mix(c,vec3(.59,.43,.257)*(.48+sd*.81+.21*grain),.73);
          // A broken damp band behind the wash and wind combing on
          // exposed dry sand. Filter the ridges at grazing angles.
          float strand=dot(vWP.xz,vec2(.41,.88))+.19*spray+.125*d1;
          float ridges=cos(strand*28.)*(1.-smoothstep(.02,.113,fwidth(strand)));
          float wrack=1.-smoothstep(.016,.115,abs(vWP.y-.59+.13*spray+.14*(grain-.5)));
          bed*=1.+.093*ridges*(1.-wet)-.32*wrack*smoothstep(.34,.72,grain+.28*d1);
          bed*=mix(vec3(1.),vec3(.28,.35,.42),wet);
          float foam=(1.-smoothstep(.008,.098,abs(edge)))*smoothstep(.39,.77,grain+.23*d1+.15*spray);
          float lace=(1.-smoothstep(.015,.17,abs(edge-.12)))*smoothstep(.61,.94,d1+.31*grain);
          c=mix(c,mix(bed,vec3(.79,.81,.77),foam*.56+lace*.23),beach);
        }
        ${contact ? 'c *= 1. - .78 * texture2D(uContact,vMapUv).r;' : ''}
        diffuseColor.rgb = c;
      }`
      );
  };
}

// ---------- geometry helpers ----------

function worldUV(pos, size, scale = null) {
  // pos holds three.js coords (x, up, -north)
  const n = pos.length / 3,
    uv = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const x = pos[i * 3],
      north = -pos[i * 3 + 2];
    if (scale) {
      uv[i * 2] = x / scale;
      uv[i * 2 + 1] = north / scale;
    } else {
      uv[i * 2] = (x + size[0] / 2) / size[0];
      uv[i * 2 + 1] = (north + size[1] / 2) / size[1];
    }
  }
  return uv;
}

function localToThreeArray(src) {
  const out = new Float32Array(src.length);
  for (let i = 0; i < src.length; i += 3) {
    out[i] = src[i];
    out[i + 1] = src[i + 2];
    out[i + 2] = -src[i + 1];
  }
  return out;
}

export function faceUp(posLocal, index) {
  // local coords are z-up: flip any triangle whose normal points down
  const idx = index.slice();
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3,
      b = idx[t + 1] * 3,
      c = idx[t + 2] * 3;
    const ux = posLocal[b] - posLocal[a],
      uy = posLocal[b + 1] - posLocal[a + 1];
    const vx = posLocal[c] - posLocal[a],
      vy = posLocal[c + 1] - posLocal[a + 1];
    if (ux * vy - uy * vx < 0) {
      const tmp = idx[t + 1];
      idx[t + 1] = idx[t + 2];
      idx[t + 2] = tmp;
    }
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

export function buildTerrain(city, ground, ortho, contact) {
  const { nx, ny, cell, sink } = city.grid;
  const [W, H] = city.size;
  const pos = new Float32Array(nx * ny * 3);
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      const x = -W / 2 + (i + 0.5) * cell,
        y = H / 2 - (j + 0.5) * cell;
      const z = ground.height[k] - (ground.flags[k] & 1 ? sink : 0);
      pos.set([x, z, -y], k * 3);
    }
  if (contact) softenBeach(pos, ground);
  // Skip quads nobody can see: inside building footprints (covered by the buildings) and deep under the sea. Edges of those areas keep their ground.
  // (paved areas keep their ground: the slits between road, curb and sidewalk meshes must show earth, not sky)
  const hidden = (k) => (ground.roofTop && ground.roofTop[k] > 0) || ground.height[k] < -2.5;
  const idx = new Uint32Array((nx - 1) * (ny - 1) * 6);
  let p = 0,
    skipped = 0;
  for (let j = 0; j < ny - 1; j++)
    for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i,
        b = a + 1,
        c = a + nx,
        d = c + 1;
      if (
        hidden(a) &&
        hidden(b) &&
        hidden(c) &&
        hidden(d) &&
        (j === 0 || hidden(a - nx)) &&
        (j >= ny - 2 || hidden(c + nx)) &&
        (i === 0 || hidden(a - 1)) &&
        (i >= nx - 2 || hidden(b + 1))
      ) {
        skipped++;
        continue;
      }
      idx[p++] = a;
      idx[p++] = c;
      idx[p++] = b;
      idx[p++] = b;
      idx[p++] = c;
      idx[p++] = d;
    }
  console.info('[world] terrain quads', (nx - 1) * (ny - 1) - skipped, 'skipped', skipped);
  const coast = new Uint8Array(nx * ny * 2);
  const edge = Array.from({ length: nx }, (_, i) => promenadeEdge(city.rambla?.edge, pos[3 * i]));
  for (let k = 0; k < nx * ny; k++) {
    if (ground.roofTop[k] || ground.height[k] < 0) continue;
    const y = -pos[3 * k + 2];
    const outer = edge[k % nx];
    // Half a cell underneath the separate pavement absorbs interpolation
    // across the last row of triangles on either side of the wall.
    if (ground.flags[k] & 13 && (outer == null || y > outer + cell * 0.5)) continue;
    const weight = duneCover(pos[3 * k], y);
    if (weight === null) continue;
    coast[k * 2] = 255;
    coast[k * 2 + 1] = Math.round(255 * weight);
  }
  const paved = new Float32Array(nx * ny);
  for (let k = 0; k < nx * ny; k++) paved[k] = ground.flags[k] & 8 ? 2 : ground.flags[k] & 4 ? 1 : 0;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(worldUV(pos, city.size), 2));
  g.setAttribute('aCoast', new THREE.BufferAttribute(coast, 2, true));
  g.setAttribute('aPaved', new THREE.BufferAttribute(paved, 1));
  g.setIndex(new THREE.BufferAttribute(idx.subarray(0, p), 1));
  g.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ map: ortho, roughness: 0.95 });
  addGroundDetail(mat, [W, H], contact);
  mat.customProgramCacheKey = () => 'terrain-contact:' + !!contact;
  if (location.search.includes('gdbg')) mat.defines = { GROUND_DEBUG: 1 };
  staticSky(mat, city);
  const mesh = new THREE.Mesh(g, mat);
  mesh.receiveShadow = true;
  mesh.name = 'terrain';
  return cullTerrain(mesh, ground);
}

// Coarse ring around the demo area so the world doesn't end in a void.
// Northernmost sea latitude along the west and east borders, used to extend the coast outside the data.
export function coastLines(city, ground) {
  const [W, H] = city.size;
  const scan = (x) => {
    // shoreline: first land cell walking north from the southern border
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
  const ext = 2600,
    step = 40,
    n = Math.round((ext * 2) / step) + 1;
  const pos = new Float32Array(n * n * 3),
    col = new Float32Array(n * n * 3);
  const land = new THREE.Color(0x56664a),
    sand = new THREE.Color(0xc2b08c);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const x = -ext + i * step,
        y = -ext + j * step,
        k = (j * n + i) * 3;
      const inner = Math.abs(x) < W / 2 - 2 && Math.abs(y) < H / 2 - 2;
      const hb = ground.heightAt(x, y);
      const isSea = ground.inside(x, y) ? hb < -0.3 : isSeaOutside(city, coast, x, y);
      let z = inner ? -30 : isSea ? -4 : Math.max(hb, 1.5) - 0.6;
      let beach = false;
      if (!inner && !isSea && !ground.inside(x, y)) {
        // ramp down to the shore instead of a cliff
        let d = 0;
        while (d < 120 && !isSeaOutside(city, coast, x, y - d)) d += 10;
        if (d < 120) {
          z = Math.min(z, -1 + (d / 120) * (z + 1));
          beach = d < 40;
        }
      }
      pos.set([x, z, -y], k);
      const c = isSea || beach ? sand : land;
      col.set([c.r, c.g, c.b], k);
    }
  const idx = [];
  for (let j = 0; j < n - 1; j++)
    for (let i = 0; i < n - 1; i++) {
      const a = j * n + i,
        b = a + 1,
        c = a + n,
        d = c + 1;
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
  let sx = 0,
    sy = 0;
  for (let i = 0; i < wallPos.length; i += 9) {
    const dx = wallPos[i + 3] - wallPos[i],
      dy = wallPos[i + 4] - wallPos[i + 1];
    const len = Math.hypot(dx, dy);
    if (len < 0.5) continue;
    const a = Math.atan2(dy, dx) * 4;
    sx += Math.cos(a) * len;
    sy += Math.sin(a) * len;
  }
  return Math.atan2(sy, sx) / 4;
}

export function buildFillerCity(city, ground) {
  const [W, H] = city.size;
  const coast = coastLines(city, ground);
  const angle = dominantAngle(city.arrays.wall_pos);
  const rnd = seededRandom(21);
  const block = 86,
    ca = Math.cos(angle),
    sa = Math.sin(angle);
  const boxes = [];
  for (let gx = -16; gx <= 16; gx++)
    for (let gy = -16; gy <= 16; gy++) {
      for (let k = 0; k < 6; k++) {
        const u = gx * block + 10 + rnd() * (block - 30),
          v = gy * block + 10 + rnd() * (block - 30);
        const x = u * ca - v * sa,
          y = u * sa + v * ca;
        const dist = Math.hypot(x, y);
        if (dist > 1500) continue;
        if (Math.abs(x) < W / 2 + 25 && Math.abs(y) < H / 2 + 25) continue;
        const hb = Math.max(ground.heightAt(x, y), 1.5);
        if (isSeaOutside(city, coast, x, y - 120)) continue; // keep the rambla strip free
        const tall = rnd() < 0.08;
        boxes.push({
          x,
          y,
          z: hb - 0.6,
          w: 12 + rnd() * 16,
          d: 12 + rnd() * 18,
          h: tall ? 28 + rnd() * 35 : 6 + rnd() * 12,
          shade: 0.5 + rnd() * 0.25,
        });
      }
    }
  const geo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const mat = new THREE.MeshStandardMaterial({ color: 0xe8dccb, roughness: 0.9 });
  const mesh = new THREE.InstancedMesh(geo, mat, boxes.length);
  const m = new THREE.Matrix4(),
    q = new THREE.Quaternion(),
    c = new THREE.Color();
  boxes.forEach((b, i) => {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), angle);
    m.compose(toThree(b.x, b.y, b.z), q, new THREE.Vector3(b.w, b.h, b.d));
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, c.setRGB(b.shade, b.shade * 0.97, b.shade * 0.92));
  });
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  console.info('[world] filler buildings', boxes.length, 'grid angle', ((angle * 180) / Math.PI).toFixed(1));
  return mesh;
}

// ---------- buildings ----------

export function buildBuildings(city, ortho, uniforms, residential) {
  const a = city.arrays;
  // Split roof triangles: steep ones (vertical steps between roof parts) get the facade material.
  const rp = a.roof_pos,
    ri = a.roof_idx;
  const flat = [],
    steep = [],
    steepU = [],
    steepB = [];
  for (let t = 0; t < ri.length; t += 3) {
    if (city.moreAccess?.roofs.has(t)) continue;
    const [i0, i1, i2] = [ri[t], ri[t + 1], ri[t + 2]];
    const p0 = [rp[i0 * 3], rp[i0 * 3 + 1], rp[i0 * 3 + 2]],
      p1 = [rp[i1 * 3], rp[i1 * 3 + 1], rp[i1 * 3 + 2]],
      p2 = [rp[i2 * 3], rp[i2 * 3 + 1], rp[i2 * 3 + 2]];
    const e1 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]],
      e2 = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const len = Math.hypot(...n) || 1;
    if (Math.abs(n[2] / len) < 0.35) {
      const dl = Math.hypot(n[0], n[1]) || 1,
        dx = -n[1] / dl,
        dy = n[0] / dl;
      for (const p of [p0, p1, p2]) {
        steep.push(...p);
        steepU.push(p[0] * dx + p[1] * dy);
        steepB.push(a.roof_bld[i0]);
      }
    } else flat.push(...p0, ...p1, ...p2);
  }
  const roofPos = localToThreeArray(new Float32Array(flat));
  const roofsNI = new THREE.BufferGeometry();
  roofsNI.setAttribute('position', new THREE.BufferAttribute(roofPos, 3));
  roofsNI.setAttribute('uv', new THREE.BufferAttribute(worldUV(roofPos, city.size), 2));
  roofsNI.computeVertexNormals();
  const roofMat = new THREE.MeshStandardMaterial({ map: ortho, roughness: 0.9, color: 0xcfcfcf });
  roofDetail(
    roofMat,
    loadTiled('gravel_concrete_diff', false),
    [city.size[0] / 2.1, city.size[1] / 2.1],
    0.55
  );
  staticSky(roofMat, city, true);
  const roofMesh = new THREE.Mesh(roofsNI, roofMat);

  const wallLocal = new Float32Array(a.wall_pos.length + steep.length);
  wallLocal.set(a.wall_pos);
  wallLocal.set(steep, a.wall_pos.length);
  const wallU = new Float32Array(a.wall_u.length + steepU.length);
  wallU.set(a.wall_u);
  wallU.set(steepU, a.wall_u.length);
  const bld = [...a.wall_bld, ...steepB];
  const n = wallLocal.length / 3;
  // Facade skirt: walls end exactly at the building base; carry their bottom 1.5 m lower so the
  // terrain can be levelled to the sidewalk at the foot of a facade without opening a slit.
  for (let i = 0; i < a.wall_pos.length / 3; i++) {
    const base = city.buildings[bld[i]][0];
    if (wallLocal[i * 3 + 2] < base + 0.05) wallLocal[i * 3 + 2] = base - 1.5;
  }
  const pos = localToThreeArray(wallLocal);
  const info = new Float32Array(n * 4),
    style = new Float32Array(n * 4),
    col = new Float32Array(n * 4);
  const front = a.wall_front;
  let plain = false;
  for (let i = 0; i < n; i++) {
    const b = city.buildings[bld[i]];
    if (residential && i % 3 === 0) {
      const j = i * 3;
      plain = residential(
        bld[i],
        (wallLocal[j] + wallLocal[j + 3] + wallLocal[j + 6]) / 3,
        (wallLocal[j + 1] + wallLocal[j + 4] + wallLocal[j + 7]) / 3
      );
    }
    info[i * 4] = b[0];
    info[i * 4 + 1] = b[1];
    info[i * 4 + 2] = b[2];
    info[i * 4 + 3] = b[3];
    const tower = b[3] > 0;
    // facade data from the pipeline (style, material, rgb, floor h, ground h, shop); older assets: a guess
    const hasF = b.length >= 12;
    style[i * 4] = hasF ? b[4] : tower ? 2 : 0;
    style[i * 4 + 1] = hasF ? b[5] : 0;
    style[i * 4 + 2] = hasF ? b[9] : 3.0;
    style[i * 4 + 3] = hasF ? b[10] : 3.6;
    col[i * 4] = hasF ? b[6] : 0.85;
    col[i * 4 + 1] = hasF ? b[7] : 0.83;
    col[i * 4 + 2] = hasF ? b[8] : 0.78;
    const fr = front && i < front.length ? front[i] : 1; // steep roof parts: treat as street facing
    col[i * 4 + 3] = fr + (hasF && b[11] ? 4 : 0);
    if (plain) {
      if (plain === 'plaster') {
        style[i * 4 + 1] = 0;
        col[i * 4] = 0.82;
        col[i * 4 + 1] = 0.82;
        col[i * 4 + 2] = 0.79;
      }
      style[i * 4] = plain === 'terrace' ? 4 : 1;
      col[i * 4 + 3] = 1;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const wallUv = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    wallUv[i * 2] = wallU[i] / 2.0;
    wallUv[i * 2 + 1] = (pos[i * 3 + 1] - info[i * 4]) / 2.0;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(wallUv, 2));
  g.setAttribute('aU', new THREE.BufferAttribute(wallU, 1));
  g.setAttribute('aInfo', new THREE.BufferAttribute(info, 4));
  g.setAttribute('aStyle', new THREE.BufferAttribute(style, 4));
  g.setAttribute('aCol', new THREE.BufferAttribute(col, 4));
  g.computeVertexNormals();
  if (city.moreAccess || city.panelCuts) {
    const walls = new Set([...(city.moreAccess?.walls || []), ...(city.panelCuts || [])]);
    const indices = new Uint32Array(n - 3 * walls.size);
    let j = 0;
    for (let i = 0; i < n; i += 3) {
      if (walls.has(i)) continue;
      indices[j++] = i;
      indices[j++] = i + 1;
      indices[j++] = i + 2;
    }
    g.setIndex(new THREE.BufferAttribute(indices, 1));
  }
  const wallMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.85,
    side: THREE.DoubleSide,
    map: loadTiled('clay_plaster_diff'),
  });
  const brickTex = loadTiled('brick_wall_02_diff');
  brickTex.anisotropy = 8;
  if (location.search.includes('debug')) wallMat.defines = { FACADE_DEBUG: 1 };
  const off = new URLSearchParams(location.search).get('facadeoff'); // test switch: bars,shutter,room,bump,frame
  if (off) {
    wallMat.defines = wallMat.defines || {};
    for (const k of off.split(',')) wallMat.defines['OFF_' + k.toUpperCase()] = 1;
  }
  wallMat.onBeforeCompile = (shader) => {
    masonryWeather(shader);
    shader.uniforms.uNight = uniforms.uNight;
    shader.uniforms.uBrick = { value: brickTex };
    shader.uniforms.uBrickNor = { value: loadTiled('brick_wall_02_nor', false) };
    shader.uniforms.uPlasterNor = { value: loadTiled('clay_plaster_nor', false) };
    shader.vertexShader =
      FACADE_VERTEX + shader.vertexShader.replace('#include <begin_vertex>', FACADE_VERTEX_MAIN);
    shader.fragmentShader =
      FACADE_FRAGMENT_PARS +
      shader.fragmentShader
        .replace('#include <metalnessmap_fragment>', FACADE_FRAGMENT_MAIN)
        .replace('#include <normal_fragment_maps>', FACADE_NORMAL)
        .replace('#include <emissivemap_fragment>', FACADE_EMISSIVE);
  };
  staticSky(wallMat, city, true);
  const wallMesh = new THREE.Mesh(g, wallMat);
  for (const m of [roofMesh, wallMesh]) {
    m.castShadow = true;
    m.receiveShadow = true;
  }
  console.info('[world] roof tris', flat.length / 9, 'steep->wall', steep.length / 9, 'wall tris', n / 3);
  return [cullSurface(roofMesh), cullSurface(wallMesh)];
}

// ---------- streets ----------

// CC0 PBR set from Poly Haven (diffuse, OpenGL normal, roughness); falls back to the canvas texture if missing.
function pbrMaterial(name, fallback, { color = 0xffffff, normalScale = 1, neutral = null } = {}) {
  const mat = new THREE.MeshStandardMaterial({ map: fallback, roughness: 0.9, color });
  if (neutral) {
    // keep the texture's pattern but replace its hue/brightness with a target color (linear)
    const target = new THREE.Color(neutral);
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uNeutral = { value: target };
      shader.fragmentShader =
        'uniform vec3 uNeutral;\n' +
        shader.fragmentShader.replace(
          '#include <map_fragment>',
          '#include <map_fragment>\n diffuseColor.rgb = uNeutral * dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)) / 0.11;'
        );
    };
  }
  const loader = new THREE.TextureLoader();
  const load = (kind, srgb, slot) =>
    loader.load(
      `./textures/${name}_${kind}_1k.jpg`,
      (t) => {
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.anisotropy = 8;
        if (srgb) t.colorSpace = THREE.SRGBColorSpace;
        mat[slot] = t;
        if (slot === 'roughnessMap') mat.roughness = 1;
        if (slot === 'normalMap') mat.normalScale.set(normalScale, normalScale);
        mat.needsUpdate = true;
      },
      undefined,
      () => console.warn('[world] texture missing', name, kind)
    );
  load('diff', true, 'map');
  load('nor', false, 'normalMap');
  load('rough', false, 'roughnessMap');
  return mat;
}

// Curb direction field: the longest horizontal edge of every curb triangle, hashed on an 8 m grid.
function curbDirections(a) {
  const p = a.curb_pos,
    idx = a.curb_idx,
    grid = new Map(),
    CELL = 8;
  if (!p || !idx) return { near: () => 0 };
  for (let t = 0; t < idx.length; t += 3) {
    let best = 0,
      ang = 0,
      mx = 0,
      my = 0;
    for (let e = 0; e < 3; e++) {
      const i = idx[t + e] * 3,
        j = idx[t + ((e + 1) % 3)] * 3;
      const dx = p[j] - p[i],
        dy = p[j + 1] - p[i + 1],
        l = Math.hypot(dx, dy);
      if (l > best) {
        best = l;
        ang = Math.atan2(dy, dx);
        mx = (p[i] + p[j]) / 2;
        my = (p[i + 1] + p[j + 1]) / 2;
      }
    }
    if (best < 0.5) continue;
    const key = `${Math.floor(mx / CELL)},${Math.floor(my / CELL)}`;
    if (!grid.has(key)) grid.set(key, []);
    grid.get(key).push([mx, my, ang]);
  }
  return {
    near(x, y) {
      const ci = Math.floor(x / CELL),
        cj = Math.floor(y / CELL);
      let best = Infinity,
        ang = 0;
      for (let r = 0; r <= 2 && best === Infinity; r++)
        for (let di = -r; di <= r; di++)
          for (let dj = -r; dj <= r; dj++) {
            for (const [sx, sy, a2] of grid.get(`${ci + di},${cj + dj}`) || []) {
              const d = (sx - x) ** 2 + (sy - y) ** 2;
              if (d < best) {
                best = d;
                ang = a2;
              }
            }
          }
      return ang;
    },
  };
}

// Non-indexed three.js positions -> uv in a frame turned with the nearest curb (per triangle, so
// neighbouring triangles along one street share a continuous tiling).
export function streetAlignedUV(pos, dirs, scale, rambla = null, edges = []) {
  const n = pos.length / 3,
    uv = new Float32Array(n * 2);
  const edgeDir = (x, y) => {
    let best = Infinity,
      ang = 0;
    for (const line of edges)
      for (let i = 1; i < line.length; i++) {
        const [ax, ay] = line[i - 1],
          [bx, by] = line[i];
        const dx = bx - ax,
          dy = by - ay,
          l2 = dx * dx + dy * dy || 1;
        const u = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2));
        const d = (ax + u * dx - x) ** 2 + (ay + u * dy - y) ** 2;
        if (d < best) {
          best = d;
          ang = Math.atan2(dy, dx);
        }
      }
    return ang;
  };
  for (let t = 0; t < n; t += 3) {
    let cx = 0,
      cy = 0;
    for (let k = 0; k < 3; k++) {
      cx += pos[(t + k) * 3];
      cy += -pos[(t + k) * 3 + 2];
    }
    const a = rambla && rambla[t] > 0.5 && edges.length ? edgeDir(cx / 3, cy / 3) : dirs.near(cx / 3, cy / 3);
    const c = Math.cos(a),
      s = Math.sin(a);
    for (let k = 0; k < 3; k++) {
      const x = pos[(t + k) * 3],
        y = -pos[(t + k) * 3 + 2];
      uv[(t + k) * 2] = (x * c + y * s) / scale;
      uv[(t + k) * 2 + 1] = (-x * s + y * c) / scale;
    }
  }
  return uv;
}

// 1 for sidewalk triangles on the Rambla promenade (IM cb_AceraRambla outline exported in props.rambla)
export function ramblaMask(pos, rambla) {
  const n = pos.length / 3,
    out = new Float32Array(n);
  const rings = (rambla && rambla.walk) || [];
  if (!rings.length) return out;
  const inside = (x, y) => {
    let c = false;
    for (const ring of rings) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i],
          [xj, yj] = ring[j];
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
      }
    }
    return c;
  };
  for (let t = 0; t < n; t += 3) {
    let cx = 0,
      cy = 0;
    for (let k = 0; k < 3; k++) {
      cx += pos[(t + k) * 3];
      cy += -pos[(t + k) * 3 + 2];
    }
    const v = inside(cx / 3, cy / 3) ? 1 : 0;
    out[t] = out[t + 1] = out[t + 2] = v;
  }
  return out;
}

function localXY(pos) {
  const n = pos.length / 3,
    out = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    out[i * 2] = pos[i * 3];
    out[i * 2 + 1] = -pos[i * 3 + 2];
  }
  return out;
}

// Keep the original city UVs outside the surveyed sidewalk strips. Project
// per fragment so triangles spanning an intersection cannot stretch the tiles.
// Plain sidewalks (see buildStreets). The Solano strips and the rambla were tuned on the earlier, lighter grey:
// they get the difference back.
const SIDEWALK_GREY = 0x6a655d,
  SIDEWALK_GREY_BEFORE = 0x9d9a93;
const sidewalkRestore = (() => {
  const a = new THREE.Color(SIDEWALK_GREY_BEFORE),
    b = new THREE.Color(SIDEWALK_GREY);
  return `vec3(${(a.r / b.r).toFixed(3)}, ${(a.g / b.g).toFixed(3)}, ${(a.b / b.b).toFixed(3)})`;
})();

function alignSolanoTiles(material) {
  const base = material.onBeforeCompile;
  material.onBeforeCompile = (shader) => {
    base(shader);
    shader.vertexShader =
      'attribute vec2 aLocalXY;\nattribute float aRambla;\nvarying vec2 vLocalXY;\nvarying float vRambla;\n' +
      shader.vertexShader.replace(
        '#include <uv_vertex>',
        '#include <uv_vertex>\n vLocalXY = aLocalXY;\n vRambla = aRambla;'
      );
    shader.fragmentShader =
      'varying vec2 vLocalXY;\nvarying float vRambla;\n' +
      shader.fragmentShader
        .replace(
          '#include <map_fragment>',
          `
      vec2 delta = vLocalXY - vec2(-33.72234,116.12997);
      vec2 local = vec2(dot(delta,vec2(-.59271852,.80540968)),
                        dot(delta,vec2(.80540968,.59271852)));
      float lateral = abs(local.y);
      bool strip = lateral > 4.5 && lateral < 14. && (
        (local.x > 6. && local.x < 99.) ||
        (local.x > -185. && local.x < -7.) ||
        (local.x > 123. && local.x < 210.));
      vec2 paving = strip ? local/1.85 : vMapUv;
      #define vMapUv paving
      #define vNormalMapUv paving
      #define vRoughnessMapUv paving
      #include <map_fragment>
    `
        )
        .replace(
          '#include <color_fragment>',
          `
      #include <color_fragment>
      if (strip || vRambla > 0.5) diffuseColor.rgb *= ${sidewalkRestore};
      if (strip) {
        // Rose paving stops at the boundary with the cream arch house.
        // Mapillary 463971901379886. Tint the existing sidewalk in place.
        if (local.y > 0. && ((local.x < -68.1 && local.x > -74.5)
            || (local.x > -117. && local.x < -108.3)
            || (local.x > -51.3 && local.x < -33.65)))
          diffuseColor.rgb *= vec3(1.12,.60,.63);
        float curb = smoothstep(4.8,6.4,lateral);
        float wall = 1.-smoothstep(8.,11.,lateral);
        vec2 grid = paving*6.;
        vec2 px = max(fwidth(grid),vec2(.001));
        vec2 distanceToEdge = abs(fract(grid+.5)-.5);
        vec2 grout = (1.-smoothstep(vec2(0.),px*.75+.021,distanceToEdge))*min(vec2(1.),.065/px);
        diffuseColor.rgb *= vec3(.78,.72,.63)*(.62+.18*curb+.2*wall)
                          * (1.-.48*max(grout.x,grout.y));
      }
      // Rose tiles on the landward sidewalk. Keep the cream and pink
      // promenade across the road in its own curb-aligned UV frame.
      float coast = local.x+.097*local.y;
      if (vRambla < .5 && local.y>28. && local.y<179. && coast> -194. && coast< -187.8) {
        vec2 joints = vec2(local.y-.097*local.x,coast)*3.33;
        vec2 pixel = max(fwidth(joints),vec2(.001));
        vec2 line = (1.-smoothstep(vec2(0.),.025+pixel*.66,abs(fract(joints+.5)-.5)))
                     * min(vec2(1.),.06/pixel);
        bool drive = (local.y>36. && local.y<65.) || (local.y>120. && local.y<139.);
        diffuseColor.rgb *= (drive ? vec3(1.04,.91,.8) : vec3(1.36,.73,.69))
                            * (1.-.44*max(line.x,line.y));
      }
      if (vRambla > 0.5) {
        // Rambla paving (Mapillary, Rambla Republica de Chile): cream tiles framed by dusty pink bands,
        // continuous pink bands across the promenade every 1.2 m
        vec2 q = vMapUv * 1.85 / 1.2;                 // 1.2 m cells in the curb-aligned frame
        vec2 f = fract(q);
        vec2 pxr = max(fwidth(q), vec2(.0005));
        float bandX = 1.0 - smoothstep(0.17 - pxr.x, 0.17 + pxr.x, f.x);
        float bandY = 1.0 - smoothstep(0.22 - pxr.y, 0.22 + pxr.y, f.y);
        float pinkAmt = bandX;   // continuous pink bands across the promenade
        vec2 sub = fract(q * 3.0), pxs = max(fwidth(q * 3.0), vec2(.001));   // 40 cm tiles inside each cell
        float joint = max(1.0 - smoothstep(0.0, pxs.x * 1.5 + 0.03, min(sub.x, 1.0 - sub.x)),
                          1.0 - smoothstep(0.0, pxs.y * 1.5 + 0.03, min(sub.y, 1.0 - sub.y)));
        float fadeR = 1.0 - smoothstep(0.05, 0.25, max(pxr.x, pxr.y));
        vec3 cream = vec3(0.74, 0.70, 0.63), pink = vec3(0.62, 0.44, 0.42);
        vec3 tileCol = mix(cream, pink, pinkAmt * fadeR + 0.3 * (1.0 - fadeR));
        float lum = dot(diffuseColor.rgb, vec3(.299, .587, .114)) / 0.62;
        diffuseColor.rgb = pow(tileCol, vec3(2.2)) * clamp(lum, 0.75, 1.2) * (1.0 - 0.25 * joint * fadeR);
      }`
        );
  };
}

// Continue the stone joints across subdivided segments, including
// on grades and around corners, without changing road or collision data.
export function curbStations(p, indices) {
  const u = new Float32Array(p.length / 3);
  let end = 0;
  for (let j = 0; j < p.length; j += 12) {
    if (!j || Math.hypot(p[j] - p[j - 9], p[j + 1] - p[j - 8]) > 0.025) end = 0;
    const k = j / 3;
    u[k] = u[k + 3] = end;
    end += Math.hypot(p[j + 3] - p[j], p[j + 4] - p[j + 1], p[j + 5] - p[j + 2]);
    u[k + 1] = u[k + 2] = end;
  }
  return Float32Array.from(indices, (i) => u[i]);
}

export function buildStreets(city, contact = null, network = []) {
  const polish = contact ? roadWear(city.size, network) : null;
  const ultra = !!contact;
  const fractures = ultra ? new THREE.TextureLoader().load('./textures/fractures.png') : null;
  if (fractures) {
    fractures.wrapS = fractures.wrapT = THREE.RepeatWrapping;
    fractures.anisotropy = 8;
  }
  // Cast-in-place road concrete has no repeating sidewalk paver joints.
  const concrete = new THREE.MeshStandardMaterial({
    map: loadTiled('gravel_concrete_diff'),
    color: 0xb8cfe8,
    roughness: 0.88,
    normalMap: loadTiled('clay_plaster_nor', false),
    normalScale: new THREE.Vector2(0.44, 0.44),
  });
  const a = city.arrays;
  const asphalt = makeAsphaltTexture(),
    tiles = makeSidewalkTexture();
  const specs = [
    // the textures are warm (concrete about 128,116,102): tinted cool so that sunlit paving reads neutral grey,
    // as in sunny Mapillary frames (about 131,131,129 sRGB)
    ['road', pbrMaterial('asphalt_02', asphalt, { color: 0xd2dceb, normalScale: 0.8 }), 3.0],
    ['road_concrete', concrete, 2.4],
    // Mapillary (Rivera, overcast and sunny): baldosas read only slightly brighter than the asphalt, warm grey
    ['sidewalk', pbrMaterial('concrete_tiles', tiles, { neutral: SIDEWALK_GREY }), 1.85],
    [
      'curb',
      new THREE.MeshStandardMaterial({ color: 0x9a9893, roughness: 0.85, side: THREE.DoubleSide }),
      null,
    ],
  ];
  const meshes = specs.map(([key, mat, scale]) => {
    if (!a[`${key}_idx`]) return null;
    const posKey = key === 'road_concrete' ? 'road_pos' : `${key}_pos`;
    let g = indexedGeometry(a[posKey], key === 'curb' ? a[`${key}_idx`] : faceUp(a[posKey], a[`${key}_idx`]));
    if (key === 'curb') {
      g = g.toNonIndexed(); // flat normals: the curb's top and face must not share smoothed normals
      // the rambla curb is red-brown granite; elsewhere the material's grey
      const mask = ramblaMask(
        g.attributes.position.array,
        city.rambla && { walk: (city.rambla.walk || []).map((r) => r) }
      );
      const col = new Float32Array(mask.length * 3).fill(1);
      for (let i = 0; i < mask.length; i++) if (mask[i] > 0.5) col.set([0.95, 0.62, 0.55], i * 3);
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      mat.vertexColors = true;
      if (ultra) {
        // The exporter emits each curb quad as bottom A,B then top B,A.
        // Reuse the original indices so the gradient follows sloping streets.
        const level = Float32Array.from(a.curb_idx, (i) => (i % 4 < 2 ? 0 : 1));
        g.setAttribute('curbLevel', new THREE.BufferAttribute(level, 1));
        g.setAttribute('curbMeters', new THREE.BufferAttribute(curbStations(a.curb_pos, a.curb_idx), 1));
      }
    }
    if (key === 'sidewalk') {
      // Baldosas run square to the street: every triangle gets the direction of the nearest curb.
      g.computeVertexNormals();
      g = g.toNonIndexed();
      const rambla = ramblaMask(g.attributes.position.array, city.rambla);
      g.setAttribute(
        'uv',
        new THREE.BufferAttribute(
          streetAlignedUV(
            g.attributes.position.array,
            curbDirections(a),
            scale,
            rambla,
            (city.rambla && city.rambla.edge) || []
          ),
          2
        )
      );
      g.setAttribute('aLocalXY', new THREE.BufferAttribute(localXY(g.attributes.position.array), 2));
      g.setAttribute('aRambla', new THREE.BufferAttribute(rambla, 1));
      alignSolanoTiles(mat);
    } else {
      if (scale)
        g.setAttribute(
          'uv',
          new THREE.BufferAttribute(worldUV(g.attributes.position.array, city.size, scale), 2)
        );
      g.computeVertexNormals();
    }
    if (ultra) pavementFinish(mat, key, contact, fractures, city.size, polish);
    if (key !== 'curb') dimSkySheen(mat, ultra ? 0.52 : 0.4);
    staticSky(mat, city);
    const m = new THREE.Mesh(g, mat);
    m.receiveShadow = true;
    m.name = key;
    return m;
  });
  const markings = buildMarkings(city);
  if (ultra && markings) pavementFinish(markings.material, 'paint', contact, fractures, city.size);
  if (markings) staticSky(markings.material, city);
  return [...meshes.filter(Boolean), markings].filter(Boolean).map(cullSurface);
}

// Mapillary 2026 (sunny frames on Rivera): the paving reads neutral grey, while the clear-sky reflection at
// grazing angles turned it blue-lilac. Scene-environment materials ignore envMapIntensity, so the specular sky
// light of the street surfaces is scaled in the shader (diffuse sky light untouched).
function dimSkySheen(mat, k) {
  // the program cache key must still tell materials apart by their earlier hooks: three's default key is the
  // hook's source text, which would be this wrapper for every material (the sidewalks got the road's program)
  const prev = mat.onBeforeCompile;
  const hadKey = mat.customProgramCacheKey !== THREE.Material.prototype.customProgramCacheKey;
  const prevKey = hadKey ? mat.customProgramCacheKey.bind(mat) : () => (prev ? prev.toString() : '');
  mat.onBeforeCompile = (shader, renderer) => {
    if (prev) prev.call(mat, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_fragment_maps>',
      `#include <lights_fragment_maps>\n  radiance *= ${k.toFixed(2)};`
    );
  };
  mat.customProgramCacheKey = () => prevKey() + '|sky-sheen' + k;
}

// Road markings (zebra crossings, stop lines, center and lane lines) from the pipeline.
function buildMarkings(city) {
  const a = city.arrays;
  if (!a.mark_pos) return null;
  const n = a.mark_pos.length / 3;
  const col = new Float32Array(n * 3);
  const white = [0.86, 0.86, 0.84],
    yellow = [0.92, 0.72, 0.15];
  for (let i = 0; i < n; i++) col.set(a.mark_col[i] ? yellow : white, i * 3);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(localToThreeArray(a.mark_pos), 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.75,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.receiveShadow = true;
  mesh.name = 'markings';
  console.info('[world] marking triangles', n / 3);
  return mesh;
}

// ---------- sea ----------

// Río de la Plata: planar reflections (Water addon) on high quality, a cheaper normal-mapped plane otherwise.
export function buildSea(quality = 'high', ground) {
  if (quality === 'high' || quality === 'ultra') {
    const normals = new THREE.TextureLoader().load('./textures/waternormals.jpg');
    normals.wrapS = normals.wrapT = THREE.RepeatWrapping;
    const field = ground && quality === 'ultra' ? shoreField(ground) : null;
    const geo = field ? seaGrid(ground.w, field.north, field.south) : new THREE.PlaneGeometry(6000, 6000);
    const water = new Water(geo, {
      textureWidth: 1024,
      textureHeight: 1024,
      waterNormals: normals,
      sunDirection: new THREE.Vector3(0.3, 0.6, 0.3),
      sunColor: 0xfff2dd,
      waterColor: 0x2f4640,
      distortionScale: 2.2,
      fog: true,
      alpha: 1.0,
    });
    if (field) coastalWater(water, ground, field);
    const reuse = ground && new URLSearchParams(globalThis.location?.search).get('seaReuse') !== '0';
    water.userData.seaReuse = !!reuse;
    if (field || reuse) scheduleSea(water, field, reuse ? ground : null);
    water.rotation.x = -Math.PI / 2;
    water.position.y = -0.05;
    water.material.uniforms.size.value = 3.0;
    water.userData.noAO = true;
    water.userData.update = (t, sunDir, sunColor, night = 0, sunlight = 1) => {
      if (field) water.material.uniforms.coastLight.value = 0.034 + (1 - night) * (0.56 + 0.41 * sunlight);
      water.material.uniforms.time.value = t * 0.6;
      if (sunDir) water.material.uniforms.sunDirection.value.copy(sunDir);
      if (sunColor) water.material.uniforms.sunColor.value.copy(sunColor);
    };
    return water;
  }
  const normal = makeWaterNormalTexture();
  normal.repeat.set(600, 600);
  const mat = new THREE.MeshStandardMaterial({
    color: 0x2f4640,
    roughness: 0.12,
    metalness: 0.0,
    normalMap: normal,
    normalScale: new THREE.Vector2(0.12, 0.12),
    envMapIntensity: 1.1,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000).rotateX(-Math.PI / 2), mat);
  mesh.position.y = -0.05;
  mesh.receiveShadow = true;
  mesh.userData.update = (t) => {
    normal.offset.set(t * 0.004, t * 0.0025);
  };
  return mesh;
}

// ---------- clouds ----------

export function buildClouds() {
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) },
      uSun: { value: new THREE.Color(1, 0.9, 0.8) },
      uShade: { value: new THREE.Color(0.55, 0.6, 0.68) },
      uOpacity: { value: 1 },
    },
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
  const a = city.arrays,
    segs = new Map();
  for (let t = 0; t < a.wall_bld.length; t += 3) {
    const b = city.buildings[a.wall_bld[t]];
    if (!b[3]) continue;
    const p = [0, 1, 2].map((k) => [
      a.wall_pos[(t + k) * 3],
      a.wall_pos[(t + k) * 3 + 1],
      a.wall_pos[(t + k) * 3 + 2],
    ]);
    const zs = p.map((v) => v[2]);
    if (Math.max(...zs) - Math.min(...zs) < b[1] * 0.6) continue; // only walls spanning most of the tower height
    // the two vertices farthest apart in plan form the wall segment
    let best = null;
    for (const [i, j] of [
      [0, 1],
      [0, 2],
      [1, 2],
    ]) {
      const d = Math.hypot(p[i][0] - p[j][0], p[i][1] - p[j][1]);
      if (!best || d > best.d) best = { d, i, j };
    }
    if (best.d < 2.5) continue;
    const e1 = [p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]],
      e2 = [p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]];
    const nx = e1[1] * e2[2] - e1[2] * e2[1],
      ny = e1[2] * e2[0] - e1[0] * e2[2];
    const nl = Math.hypot(nx, ny) || 1;
    const A = p[best.i],
      B = p[best.j];
    const key =
      [A[0], A[1], B[0], B[1]]
        .map((v) => Math.round(v * 2))
        .sort()
        .join(',') +
      ':' +
      a.wall_bld[t];
    if (!segs.has(key))
      segs.set(key, {
        ax: A[0],
        ay: A[1],
        bx: B[0],
        by: B[1],
        nx: nx / nl,
        ny: ny / nl,
        b,
        id: a.wall_bld[t],
      });
  }
  return [...segs.values()];
}

export function buildBalconies(city, residential) {
  const segs = towerOutlineSegments(city);
  const support = balconySupport(city.arrays, segs);
  const corner = ramblaCorner(city);
  const slabs = [],
    DEPTH = 1.1,
    FLOOR = 3.0;
  for (const s of segs) {
    if (corner?.replaces(s) || residential?.(s.id, (s.ax + s.bx) / 2, (s.ay + s.by) / 2)) continue;
    const len = Math.hypot(s.bx - s.ax, s.by - s.ay);
    const [base, height, seed] = s.b;
    // balconies face the view (south/east/west) on banded towers; slabs line up with the facade's floor bands
    if (s.ny > 0.35 || len > 28) continue;
    if (s.b.length >= 12 && s.b[4] !== 2) continue; // glass curtain walls have no balconies
    const fh = s.b.length >= 12 ? s.b[9] : FLOOR,
      gh = s.b.length >= 12 ? s.b[10] : 3.6;
    const everyOther = seed > 0.7;
    for (let z = base + gh + fh, k = 0; z < base + height - 2.5; z += fh, k++) {
      if (everyOther && k % 2) continue;
      // Keep the same minimum run as towerOutlineSegments. Cut back the
      // slab and railing together if this floor has a shorter footprint.
      for (const [start, end] of support(s, z - 0.09)) {
        if (end - start < 2.5) continue;
        const mid = (start + end) / (2 * len);
        slabs.push({
          cx: s.ax + mid * (s.bx - s.ax) + (s.nx * DEPTH) / 2,
          cy: s.ay + mid * (s.by - s.ay) + (s.ny * DEPTH) / 2,
          z: z - 0.09,
          len: end - start,
          angle: Math.atan2(s.nx, -s.ny),
        });
      }
    }
  }
  const slabGeo = new THREE.BoxGeometry(1, 0.18, DEPTH);
  // In slab space -Z meets the wall. Occlude the inside corner most,
  // opening up towards the outer lip. Shared by every balcony instance.
  const { position, normal } = slabGeo.attributes;
  const shade = [];
  for (let i = 0; i < position.count; i++) {
    const recess = 0.5 - position.getZ(i) / DEPTH;
    const shadeAtCorner = 1 - recess * (normal.getY(i) < -0.5 ? 0.46 : 0.22);
    shade.push(shadeAtCorner, shadeAtCorner, shadeAtCorner);
  }
  slabGeo.setAttribute('color', new THREE.Float32BufferAttribute(shade, 3));
  const railGeo = new THREE.BoxGeometry(1, 1.0, 0.04).translate(0, 0.59, DEPTH / 2 - 0.02);
  const slabMesh = new THREE.InstancedMesh(
    slabGeo,
    new THREE.MeshStandardMaterial({ color: 0xe8e6e1, vertexColors: true, roughness: 0.8 }),
    slabs.length
  );
  const railMesh = new THREE.InstancedMesh(
    railGeo,
    new THREE.MeshStandardMaterial({
      color: 0x8fa3a6,
      roughness: 0.1,
      metalness: 0.3,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    }),
    slabs.length
  );
  const m = new THREE.Matrix4(),
    q = new THREE.Quaternion(),
    up = new THREE.Vector3(0, 1, 0);
  slabs.forEach((sl, i) => {
    q.setFromAxisAngle(up, sl.angle);
    m.compose(toThree(sl.cx, sl.cy, sl.z), q, new THREE.Vector3(Math.max(sl.len - 0.3, 0.5), 1, 1));
    slabMesh.setMatrixAt(i, m);
    railMesh.setMatrixAt(i, m);
  });
  slabMesh.castShadow = true;
  slabMesh.receiveShadow = true;
  railMesh.userData.noAO = true;
  const group = new THREE.Group();
  group.add(slabMesh, railMesh);
  if (corner) group.add(corner.group);
  console.info('[world] balcony segments', segs.length, 'slabs', slabs.length);
  return group;
}

// Scattered trees on the surrounding land so the outskirts don't read as bare slopes.
export function fillerTrees(city, ground) {
  const [W, H] = city.size;
  const coast = coastLines(city, ground);
  const rnd = seededRandom(77),
    out = [];
  for (let i = 0; i < 2600; i++) {
    const x = (rnd() - 0.5) * 1400,
      y = (rnd() - 0.5) * 1800;
    if (Math.abs(x) < W / 2 + 6 && Math.abs(y) < H / 2 + 6) continue;
    if (isSeaOutside(city, coast, x, y - 15)) continue;
    const h = 6 + rnd() * 8;
    out.push([x, y, Math.max(ground.heightAt(x, y), 1.5) - 0.6, h, 2.5 + rnd() * 2.5, 'default']);
  }
  return out;
}
