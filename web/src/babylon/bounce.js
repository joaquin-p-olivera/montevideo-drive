import { interreflection } from './interreflection.js';
import { spreadLight } from './film.js';
import { CityMaterial } from './city-material.js';
import { attachStreetField, wallKinds, wallField, WallBounce } from './wall-bounce.js';
import { RawTexture, Texture } from '@babylonjs/core';
import { irradianceField } from '../irradiance-field.mjs';
import { lampHeads } from '../prop-instances.js';
import { lampProfile, lampLevel, smoothstep } from '../light-profile.mjs';
import { shopSpill } from '../shop-spill.js';
import { blendStreet } from './play-light.js';
import { solar } from './solar.js';

const receivers = new Set([
  'road',
  'road_concrete',
  'sidewalk',
  'promenade',
  'beach-path',
  'curb',
  'mark',
  'ground',
]);

// The heat maps are north-first and sampled in metres. Use UV2 so the
// orientation/scale of the PBR tiling in UV1 has no bearing on illumination.
export function groundCoords(group, ground) {
  if (!receivers.has(group.kind)) return;
  const p = group.positions,
    uv = (group.uv2 = new Float32Array((p.length / 3) * 2));
  for (let i = 0, j = 0; i < p.length; i += 3) {
    uv[j++] = 0.5 + (p[i] - 116) / ground.w;
    uv[j++] = 0.5 + (p[i + 2] - 188) / ground.h;
  }
}

// Beyond Solano the luminaires sit on one side of Rivera, 10–12 m from
// the axis. Recover part of their diffuse skirt towards the opposite stop.
// Work in survey metres once at bake time, before combining with shop spill.
function riveraSkirt(scattered, nx, ny, w, h, cell) {
  const c = Math.cos(0.559),
    s = Math.sin(0.559);
  const first = Math.max(0, Math.floor((w / 2 - 102) / cell)),
    last = Math.min(nx, Math.ceil((w / 2 + 20) / cell));
  for (let j = Math.max(0, Math.floor((h / 2 - 280) / cell)); j < ny; j++) {
    const y = h / 2 - (j + 0.5) * cell - 192.99;
    if (y < 0) break;
    for (let i = first; i < last; i++) {
      const x = (i + 0.5) * cell - w / 2 + 111.71;
      const along = x * c + y * s;
      const across = x * s - y * c;
      const reach = smoothstep(along, 20, 38) * (1 - smoothstep(along, 120, 145));
      const lane = 1 - smoothstep(Math.abs(across + 1), 4, 9);
      scattered[j * nx + i] *= 1 + 1.1 * reach * lane;
    }
  }
}

export function streetPools(heads, { nx, ny, w, h, cell }, openings = [], focused = false) {
  const direct = new Float32Array(nx * ny),
    scattered = new Float32Array(nx * ny);
  for (const [x, y] of heads) {
    const cx = (x + w / 2) / cell - 0.5,
      cy = (h / 2 - y) / cell - 0.5,
      r = Math.ceil(42 / cell);
    for (let j = Math.max(0, Math.ceil(cy - r)); j <= Math.min(ny - 1, cy + r); j++) {
      for (let i = Math.max(0, Math.ceil(cx - r)); i <= Math.min(nx - 1, cx + r); i++) {
        const [a, b] = lampProfile(cell * Math.hypot(i - cx, j - cy));
        const id = j * nx + i;
        direct[id] += a;
        scattered[id] += b;
      }
    }
  }
  if (focused) riveraSkirt(scattered, nx, ny, w, h, cell);
  const out = new Uint8Array(nx * ny * 4);
  // Reuse the WebGL aperture projection. Its warm and cool channels
  // are temporary, so no extra map or draw is needed at night.
  shopSpill(out, nx, ny, w, h, openings);
  for (let i = 0; i < nx * ny; i++) {
    // Restrict overlap to a weak skirt. Keep distinct amber pools
    // even where two sides of a crossing have their own lamp heads.
    const t = Math.min(240, lampLevel(direct[i], focused ? scattered[i] * 0.39 : scattered[i]));
    const warm = out[4 * i + 2],
      cool = out[4 * i + 3];
    out[4 * i] = Math.min(255, t + 0.94 * warm + 0.73 * cool);
    out[4 * i + 1] = Math.min(255, (focused ? 0.66 : 0.81) * t + 0.75 * warm + 0.82 * cool);
    out[4 * i + 2] = Math.min(255, (focused ? 0.36 : 0.59) * t + 0.49 * warm + 0.97 * cool);
    out[4 * i + 3] = 255;
  }
  return out;
}

export function indirect(scene, pilot, materials) {
  const { ground, props, crowns, city } = pilot;
  const { nx, ny } = ground;
  const wide = pilot.volume && pilot.film?.bounce;
  const courtyard = wide && pilot.riveraDetail;
  const bounce = irradianceField(ground, crowns, city, wide, courtyard);
  const secondary = wide && !pilot.singleBounce ? interreflection(ground) : null;
  const spread = pilot.film?.bounce ? spreadLight(ground) : null;
  let lastQuarter;
  const heads = lampHeads(props.lamps, ground);
  function map(bytes, name) {
    const tex = RawTexture.CreateRGBATexture(
      bytes,
      nx,
      ny,
      scene,
      false,
      false,
      Texture.BILINEAR_SAMPLINGMODE
    );
    tex.name = name;
    tex.gammaSpace = false;
    tex.coordinatesIndex = 1;
    tex.wrapU = tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    return tex;
  }
  const day = map(bounce.data, 'Street bounce');
  const openings = pilot.store ? [...(pilot.shopOpenings ?? []), pilot.store.opening] : pilot.shopOpenings;
  const play = pilot.stablePlay && pilot.riveraDetail;
  const lamps = streetPools(heads, ground, openings, play);
  for (let i = 3; i < lamps.length; i += 4) lamps[i] = bounce.data[i];
  const night = map(lamps, 'Municipal luminaires');
  const bytes = new Uint8Array(lamps.length);
  const walls = {
    texture: map(bytes, 'Vertical bounce'),
    ground,
    gain: 0,
    lamps: 0,
    block: pilot.riveraBlock,
  };
  if (pilot.stablePlay && pilot.riveraDetail) attachStreetField(scene, walls);
  for (const [kind, mat] of materials) {
    if (wallKinds.has(kind)) new WallBounce(mat, walls);
  }
  for (const mat of pilot.fitted?.walls ?? []) new WallBounce(mat, walls);
  if (pilot.store?.shell) new WallBounce(pilot.store.shell, walls);
  let wallSource;
  const surfaces = [...receivers].map((k) => materials.get(k)).filter(Boolean);
  for (const mat of surfaces) new CrownShade(mat, wide, play, walls);
  let blended, lastMix, lastCover;
  let daytime = bounce.data;
  function set(dark, enabled, hour, energy) {
    // The exported field uses a sun vector pointing out of the scene.
    // Only rebuild it on a clock change, never on the frame loop.
    const quarter = Math.round(hour * 4);
    const useLamps = energy ? energy.lamps === 1 : dark;
    const rebuild = !useLamps && enabled && quarter !== lastQuarter;
    if (rebuild) {
      const [x, y, z] = solar(quarter / 4).direction;
      bounce.update({ x: -x, y: -y, z: -z });
      if (secondary) {
        const begin = performance.now();
        secondary(bounce.data);
        pilot.bounceMs = performance.now() - begin;
      }
      spread?.(bounce.data);
      lastQuarter = quarter;
    }
    // Bound full-field uploads during a fade. The shader light gains
    // still interpolate at simulation frequency.
    if (energy && ![0, 0.74, 0.87].includes(energy.cover)) {
      energy = { ...energy, cover: Math.round(energy.cover * 10) / 10 };
    }
    // Update only on a clock or weather change. Reuse the daylight
    // texture and its sampler throughout twilight, including on walls.
    if (!useLamps && (rebuild || energy?.lamps !== lastMix || energy?.cover !== lastCover)) {
      daytime = bounce.data;
      if (energy && (energy.lamps || energy.cover)) {
        blended ??= new Uint8Array(lamps.length);
        daytime = blendStreet(blended, bounce.data, lamps, energy);
      }
      day.update(daytime);
      wallSource = undefined;
      lastMix = energy?.lamps;
      lastCover = energy?.cover;
    }
    const source = useLamps ? lamps : daytime;
    if (source !== wallSource) {
      walls.texture.update(wallField(bytes, source, ground.height));
      wallSource = source;
    }
    walls.lamps = energy?.lamps ?? 0;
    walls.gain =
      energy?.wall ?? (dark ? 0.35 : enabled ? (courtyard ? 1.04 : wide ? 0.83 : spread ? 0.66 : 0.54) : 0);
    const tex = useLamps ? night : day;
    tex.level =
      energy?.ground ??
      (dark ? 0.205 : enabled ? (courtyard ? 0.154 : wide ? 0.117 : spread ? 0.091 : 0.077) : 0);
    for (const mat of surfaces) mat.lightmapTexture = tex;
  }
  return { set, heads };
}

// The irradiance field already carries sky coverage in alpha. Use this
// for broad ambient attenuation beyond the dynamic sun shadow frustum.
// Blend into terrain shadows outside the local shadow map in Volume.
class CrownShade extends CityMaterial {
  constructor(mat, wide, play, walls) {
    super(mat, 'Canopy cover', 187, {}, true, true);
    this.wide = wide;
    this.play = play;
    this.walls = walls;
  }
  getClassName() {
    return 'BuceoCrownShade';
  }
  getUniforms() {
    return { ubo: [{ name: 'streetNight', size: 1, type: 'float' }] };
  }
  bindForSubMesh(buffer) {
    buffer.updateFloat('streetNight', this.walls.lamps);
  }
  chunks(stage) {
    if (stage !== 'fragment') return null;
    return {
      CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: `
        #if defined(LIGHTMAP) && defined(REFLECTION)
          finalIrradiance *= 1. - .56*lightmapColor.a;
          ${
            this.play
              ? `
          // Babylon adds light maps after shading. Return the receiver
          // colour here so lamp pools retain cracks, joints and paint.
          let receiver: vec3f = clamp(.21+surfaceAlbedo*3.6,vec3f(.21),vec3f(1.48));
          // Lift the shoulder of distant pools without brightening lamp
          // cores, unlit courtyards, or the car's immediate headlight beam.
          let roadRange: f32 = length(scene.vEyePosition.xyz-fragmentInputs.vPositionW);
          let streetLift: f32 = uniforms.streetNight*smoothstep(24.,83.,roadRange)*(1.-smoothstep(.055,.25,lightmapColor.r));
          lightmapColor = vec4f(lightmapColor.rgb*receiver*(1.+streetLift*1.32),lightmapColor.a);
          `
              : ''
          }
          ${
            this.wide
              ? `
          let beyondMap: f32 = smoothstep(32.,64.,length(scene.vEyePosition.xyz-fragmentInputs.vPositionW));
          finalDiffuse *= 1.-.69*beyondMap*lightmapColor.a;
          `
              : ''
          }
        #endif
      `,
    };
  }
}
