import { RawTexture, Texture } from '@babylonjs/core';
import { CityMaterial } from './city-material.js';
import { roadFilm } from './road-film.js';

// Cylindrical radiance map centred on the moving car. Resolve azimuth in
// world space, with the same east/south convention as the district meshes.
// One height sweep per column instead of six extra renders of the city.
const width = 192,
  height = 64;
const tau = Math.PI * 2;
const clamp = (n, high) => Math.min(high, Math.max(0, n));
export function panorama(bytes, ground, trees, vehicles, p) {
  bytes.fill(0);
  const eye = p.z + 1.12;
  const column = (x, y) => width * (0.5 + Math.atan2(p.y - y, x - p.x) / tau);
  const row = (slope) => Math.floor((height * (slope + 0.48)) / 2.25);
  function pixel(i, j, r, g, b, a) {
    const k = 4 * (width * j + ((i + width) % width));
    bytes[k] = r;
    bytes[k + 1] = g;
    bytes[k + 2] = b;
    bytes[k + 3] = a;
  }
  for (let i = 0; i < width; i++) {
    const angle = tau * ((i + 0.5) / width - 0.5);
    const x = Math.cos(angle),
      y = -Math.sin(angle);
    let top = row(-0.04);
    for (let d = 3; d < 69; d += 1.5) {
      const east = p.x + x * d,
        north = p.y + y * d;
      const roof = ground.roofAt(east, north);
      if (!(roof > 0)) continue;
      const end = clamp(row((roof - eye) / d), height);
      if (end <= top) continue;
      const wall = Math.abs(x) > Math.abs(y) ? north : east;
      const warm = 27 * Math.cos(Math.floor((east + north) / 16));
      for (; top < end; top++) {
        const h = d * (((top + 0.5) / height) * 2.25 - 0.48) + 1.12;
        const window = Math.abs(Math.sin(wall * 1.3)) < 0.79 && Math.abs(Math.cos(h * 0.98)) < 0.86;
        const shade = window ? 32 : 102 + warm;
        pixel(i, top, shade, shade + 5, shade + (window ? 24 : 10), 220);
      }
    }
  }
  for (const [x, y, z, h, r] of trees) {
    const d = Math.hypot(x - p.x, y - p.y);
    if (d < 1 || d > 38) continue;
    const centre = Math.round(column(x, y));
    const extent = Math.ceil((width * Math.atan2(r * 0.62, d)) / tau);
    const crown = row((z + h * 0.72 - eye) / d);
    const radius = Math.max(1, Math.round((height * h * 0.28) / (2.25 * d)));
    for (let u = -extent; u <= extent; u++) {
      const half = radius * Math.sqrt(1 - (u / extent) ** 2);
      for (let j = Math.max(0, Math.ceil(crown - half)); j <= Math.min(height - 1, crown + half); j++) {
        const fleck = Math.sin(17 * u + 93 * j + x);
        if (fleck > -0.84) pixel(centre + u, j, 13 + fleck * 8, 32 + fleck * 14, 19, 235);
      }
    }
  }
  for (const v of vehicles) {
    const d = Math.hypot(v.x - p.x, v.y - p.y);
    if (d < 1 || d > 23) continue;
    const centre = Math.round(column(v.x, v.y)),
      side = Math.abs(Math.sin(v.heading - Math.atan2(v.y - p.y, v.x - p.x)));
    const extent = Math.ceil((width * Math.atan2(v.width + side * (v.half - v.width), d)) / tau);
    for (let u = -extent; u <= extent; u++) {
      const high = row((v.half > 4 ? 2 : 0.39 - 0.44 * (u / extent) ** 4) / d);
      for (let j = Math.max(0, row(-1.1 / d)); j <= Math.min(height - 1, high); j++) {
        const light = Math.abs(u) > 0.66 * extent && j === row(-0.37 / d);
        pixel(centre + u, j, light ? 228 : 52, light ? 27 : 60, light ? 12 : 69, 245);
      }
    }
  }
}

export function carPanorama(scene, pilot, settings) {
  const pixels = new Uint8Array(width * height * 4);
  const texture = RawTexture.CreateRGBATexture(
    pixels,
    width,
    height,
    scene,
    false,
    false,
    Texture.BILINEAR_SAMPLINGMODE
  );
  texture.wrapU = Texture.WRAP_ADDRESSMODE;
  texture.wrapV = Texture.CLAMP_ADDRESSMODE;
  texture.gammaSpace = false;
  const film = roadFilm(scene);
  const nearby = [];
  const trees = pilot.props.trees ?? [];
  const cells = new Map();
  for (const tree of trees) {
    const key = Math.floor(tree[0] / 40) * 4096 + Math.floor(tree[1] / 40);
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(tree);
  }
  let last = -Infinity,
    cell,
    quality;
  for (const mat of scene.materials) {
    if (!/^(GT (paint|roof|glass|chrome)|C-Elysée (Paint|Glass|Trim))$/.test(mat.name)) continue;
    new StreetImage(mat, texture);
  }
  return () => {
    const p = pilot.drive.car;
    const mode = settings.carDetail ?? 1;
    film.detail = mode;
    if (!mode || (mode === quality && film.time >= last && film.time - last < (mode === 2 ? 0.075 : 0.16)))
      return;
    quality = mode;
    last = film.time;
    const { x, y } = p.pos;
    const bin = Math.floor(x / 40) * 4096 + Math.floor(y / 40);
    if (bin !== cell) {
      cell = bin;
      nearby.length = 0;
      for (let i = -1; i <= 1; i++)
        for (let j = -1; j <= 1; j++) nearby.push(...(cells.get(bin + i * 4096 + j) ?? []));
    }
    panorama(pixels, pilot.ground, nearby, pilot.actors.vehicles, { x, y, z: p.z });
    texture.update(pixels);
  };
}

class StreetImage extends CityMaterial {
  constructor(mat, map) {
    super(mat, 'Traffic reflections', 201, {}, true, true);
    this.map = map;
  }
  getClassName() {
    return 'StreetImage';
  }
  getSamplers(list) {
    list.push('carStreet');
  }
  getActiveTextures(list) {
    list.push(this.map);
  }
  getUniforms() {
    return { ubo: [{ name: 'carView', size: 4, type: 'vec4' }] };
  }
  bindForSubMesh(buffer, scene) {
    const f = roadFilm(scene);
    buffer.setTexture('carStreet', this.map);
    buffer.updateFloat4('carView', scene.environmentIntensity, f.detail ?? 1, f.heading ?? 0, f.water);
  }
  chunks(stage) {
    // Locate the rear-facing insert on each stock side mirror, in mesh metres.
    const insert = {
      'GT glass': [0.65, 0.985, 0.947, 0.1, 0.048],
      'GT chrome': [0.18, 0.81, 0.842, 0.06, 0.023],
      'C-Elysée Trim': [0.63, 1.04, 0.8, 0.088, 0.059],
    }[this._material.name];
    if (stage !== 'fragment')
      return insert
        ? {
            CUSTOM_VERTEX_DEFINITIONS: 'varying mirrorLocal: vec3f;',
            CUSTOM_VERTEX_MAIN_END: 'vertexOutputs.mirrorLocal=vertexInputs.position;',
          }
        : null;
    const glass = /glass/i.test(this._material.name);
    const trim = /Trim|chrome/.test(this._material.name);
    return {
      CUSTOM_FRAGMENT_DEFINITIONS:
        'var carStreetSampler: sampler; var carStreet: texture_2d<f32>;' +
        (insert ? 'varying mirrorLocal: vec3f;' : ''),
      CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR: insert
        ? `
      {
        let pointM: vec3f = fragmentInputs.mirrorLocal;
        let mirrorST: vec2f = (vec2f(abs(pointM.z),pointM.y)-vec2f(${insert[2]},${insert[1]}))/vec2f(${insert[3]},${insert[4]});
        if(uniforms.carView.y>1.5 && abs(pointM.x-${insert[0]})<.042 && dot(mirrorST,mirrorST)<1.){
          let bearingM: f32 = -uniforms.carView.z+sign(pointM.z)*(.32+.42*mirrorST.x);
          let mirrorUV: vec2f = vec2f(bearingM*.15915494,(.49+.21*mirrorST.y)/2.25);
          let rearM: vec4f = textureSampleLevel(carStreet,carStreetSampler,mirrorUV,0.);
          let skyM: vec3f = mix(vec3f(.14,.14,.155),vec3f(.51,.66,.82),smoothstep(-.29,.16,mirrorST.y));
          finalColor=vec4f(mix(skyM,rearM.rgb,rearM.a)*(.37+uniforms.carView.x),1.);
        }
      }`
        : '',
      CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: `
#ifdef REFLECTION
{
 let streetRay: vec3f = reflect(-viewDirectionW,normalW);
 let streetSlope: f32 = streetRay.y/max(.02,length(streetRay.xz));
 let streetU: f32 = .5+atan2(streetRay.z,streetRay.x+.00001)*.15915494;
 let streetUV: vec2f = vec2f(streetU,clamp((streetSlope+.48)/2.25,.01,.99));
 let streets: vec4f = textureSampleLevel(carStreet,carStreetSampler,streetUV,0.);
 let streetRim: f32 = 1.-min(1.,abs(dot(viewDirectionW,normalW)));
 let streetMix: f32 = step(.5,uniforms.carView.y)*streets.a*(1.-smoothstep(1.57,1.76,streetSlope))*${glass ? '.81' : trim ? '.28' : '.49'};
 let streetGain: f32 = uniforms.carView.x*(.36+.72*streetRim+.15*uniforms.carView.w);
 finalRadianceScaled=mix(finalRadianceScaled,streets.rgb*streetGain,streetMix);
}
#endif`,
    };
  }
}
