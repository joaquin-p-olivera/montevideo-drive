import { moisture } from './grass.js';
import { openSpace, surfaceField } from './land-cover.js';
import { CityMaterial } from './city-material.js';
import { vergeGrass } from '../verge-grass.js';

// Classify at the height grid resolution. Never display the aerial photo
// itself on a yard or bake parked cars and tree shadows into driveways.
export function yardPhoto() {
  const photo = new Image();
  photo.src = './assets/ortho_small.jpg';
  return photo;
}

export async function parcelColors(ground, pilot, photo = yardPhoto()) {
  const { nx, ny } = ground;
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
}

// Both the core and the remote roof streams use the same material.
// Sampling the field per fragment avoids triangle-shaped grass edges.
export class LandCover extends CityMaterial {
  constructor(mat, field, grass, patina = false) {
    super(mat, 'Buceo surface survey', 183, {}, true, true);
    this.field = field;
    this.grass = grass;
    this.patina = patina;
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
        let metre: vec2f =lotPos;
        ${moisture}
        let straw: f32 =smoothstep(.21,1.08,.14+.58*swale+1.34*(roots.g-.48)+.38*(blades.r-.43));
        let turf: vec3f =mix(vec3f(.032,.079,.017),vec3f(.142,.123,.049),straw)*clamp(1.88*blades.g+.04,.33,1.6);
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
        // Stagger waterproofing joints on flat surfaces, with a
        // filtered width so the grid fades before it can shimmer.
        let roll: vec2f =vec2f(dot(lotPos,vec2f(.825,-.565)),dot(lotPos,vec2f(.565,.825)));
        let bond: vec2f =vec2f(roll.x,(roll.y+floor(roll.x)*2.15)*.19);
        let edge: vec2f =abs(fract(bond+.5)-.5);
        let width: vec2f =max(fwidth(bond),vec2f(.001));
        let seam: vec2f =(vec2f(1.)-smoothstep(vec2f(0.),width+vec2f(.027,.006),edge))*min(vec2f(1.),vec2f(.035,.007)/width);
        let cap: f32 =smoothstep(.95,.998,abs(geometricNormalW.y));
        surfaceAlbedo=clamp((.09+1.07*roofing.g)*roofLight*vec3f(.50,.55,.59),vec3f(.014),vec3f(.27))*(1.-.38*cap*max(seam.x,seam.y));
        ${
          this.patina
            ? `
        // Taller neighbours reduce the surveyed sky term. Let sheltered
        // rolls retain moisture, and fade their laps at oblique angles.
        let runoff: f32 =smoothstep(.12,.56,survey.g)*smoothstep(.26,.64,roofing.g);
        let tar: f32 =fract(52.982*fract(dot(floor(bond),vec2f(.06711,.00584))));
        let membrane: f32 =cap*(1.-smoothstep(.09,.52,max(width.x,width.y)));
        surfaceAlbedo*=mix(vec3f(.64,.70,.73),vec3f(.98,.94,.89),runoff)*(1.+membrane*.24*(tar-.5));
        `
            : ''
        }
      `
      }
    `,
    };
  }
}
