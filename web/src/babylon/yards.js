import { openSpace, surfaceField } from './land-cover.js';
import { CityMaterial } from './city-material.js';
import { gardenAt, vergeGrass } from '../verge-grass.js';

// Classify at the height grid resolution. Never display the aerial photo
// itself on a yard or bake parked cars and tree shadows into driveways.
export async function parcelColors(ground, pilot) {
  const { nx, ny } = ground;
  const photo = new Image();
  photo.src = './assets/ortho_small.jpg';
  await photo.decode();
  if (pilot) pilot.grass = vergeGrass(ground, { image: photo }, pilot.palms);
  const canvas = document.createElement('canvas');
  canvas.width = nx;
  canvas.height = ny;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(photo, 0, 0, nx, ny);
  const pixels = ctx.getImageData(0, 0, nx, ny).data;
  if (pilot) {
    canvas.width = ground.w;
    canvas.height = ground.h;
    openSpace(ctx);
    pilot.cover = surfaceField(ground, pixels, ctx.getImageData(0, 0, ground.w, ground.h).data);
  }
  return pixels;
}

export function lawnAt(x, y, flags, roof, pixels, i) {
  if (roof || flags & 12) return false;
  const mapped = gardenAt(x, y);
  if (mapped !== null) return mapped;
  if (!pixels || flags & 1) return false;
  const k = 4 * i,
    green = pixels[k + 1];
  return green > 58 && green > pixels[k] + 9 && green > pixels[k + 2] + 12;
}

// Both the core and the remote roof streams use the same material.
// Sampling the field per fragment avoids triangle-shaped grass edges.
export class LandCover extends CityMaterial {
  constructor(mat, field, grass) {
    super(mat, 'Buceo surface survey', 183, {}, true, true);
    this.field = field;
    this.grass = grass;
  }
  getClassName() {
    return 'BuceoLandCover';
  }
  getSamplers(list) {
    list.push('surfaceSurvey');
    if (this.grass) list.push('yardGrass');
  }
  getActiveTextures(list) {
    list.push(this.field);
    if (this.grass) list.push(this.grass);
  }
  isReadyForSubMesh() {
    return this.field.isReady() && (!this.grass || this.grass.isReady());
  }
  bindForSubMesh(buffer) {
    buffer.setTexture('surfaceSurvey', this.field);
    if (this.grass) buffer.setTexture('yardGrass', this.grass);
  }
  chunks(stage) {
    if (stage !== 'fragment') return null;
    const yard = this._material.name === 'ground';
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `
       var surfaceSurveySampler: sampler;
       var surfaceSurvey: texture_2d<f32>;
       ${
         yard
           ? `var yardGrassSampler: sampler;
       var yardGrass: texture_2d<f32>;`
           : ''
       }
    `,
      CUSTOM_FRAGMENT_BEFORE_LIGHTS: `
      let lotPos: vec2f =fragmentInputs.vPositionW.xz-vec2f(116.,188.);
      let lotUV: vec2f =vec2f(.5)+lotPos/vec2f(1100.,1000.);
      let survey: vec4f =textureSample(surfaceSurvey,surfaceSurveySampler,lotUV);
      ${
        yard
          ? `
        let blades: vec3f =textureSample(yardGrass,yardGrassSampler,lotPos*.34).rgb;
        let roots: vec3f =textureSample(yardGrass,yardGrassSampler,vec2f(dot(lotPos,vec2f(.041,.024)),dot(lotPos,vec2f(-.024,.041)))).rgb;
        let straw: f32 =smoothstep(.22,.83,.49+.28*sin(dot(lotPos,vec2f(.21,.13)))+.95*(roots.g-.54)+.17*sin(lotPos.y*.48));
        let turf: vec3f =mix(vec3f(.042,.098,.023),vec3f(.173,.158,.058),straw)*clamp(1.65*blades.g+.09,.44,1.48);
        let mask: f32 =smoothstep(.17,.83,survey.a+.41*(blades.g-.54));
        let path: vec3f =pow(albedoTexture.rgb,vec3f(2.2))*vec3f(.68,.76,.84)*(.78+.35*roots.g);
        surfaceAlbedo=mix(path,turf,mask);
        normalW=normalize(mix(normalW,geometricNormalW,.84*mask));
      `
          : `
        // Roof chroma follows the orthophoto. The roof-height grid
        // attenuates light at neighbouring taller structures.
        let roofLight: vec3f =survey.rgb*survey.rgb;
        let roofing: vec3f =pow(albedoTexture.rgb,vec3f(2.2));
        surfaceAlbedo=clamp((.33+1.33*roofing.g)*roofLight*vec3f(.72,.77,.81),vec3f(.036),vec3f(.51));
      `
      }
    `,
    };
  }
}
