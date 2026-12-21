import { MaterialPluginBase, ShaderLanguage } from '@babylonjs/core';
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
  return ctx.getImageData(0, 0, nx, ny).data;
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

// Reuse the grass scan on the existing terrain draw. The blue channel
// carries inverse coverage so concrete keeps its original neutral colour.
export class Yards extends MaterialPluginBase {
  constructor(mat, texture) {
    super(mat, 'Buceo yards', 183, {}, true, true);
    this.turf = texture('./textures/leafy_grass_diff_1k.jpg');
  }
  getClassName() {
    return 'BuceoYards';
  }
  isCompatible(language) {
    return language === ShaderLanguage.WGSL;
  }
  getSamplers(list) {
    list.push('yardGrass');
  }
  getActiveTextures(list) {
    list.push(this.turf);
  }
  isReadyForSubMesh() {
    return this.turf.isReady();
  }
  bindForSubMesh(buffer) {
    buffer.setTexture('yardGrass', this.turf);
  }
  getCustomCode(stage) {
    if (stage !== 'fragment') return null;
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `
        var yardGrassSampler: sampler;
        var yardGrass: texture_2d<f32>;
      `,
      CUSTOM_FRAGMENT_BEFORE_LIGHTS: `
        let turf=textureSample(yardGrass,yardGrassSampler,fragmentInputs.vPositionW.xz*.43).rgb;
        let yard=smoothstep(.12,.78,1.-fragmentInputs.vColor.b+(turf.g-.5)*.22);
        surfaceAlbedo=mix(surfaceAlbedo,pow(turf,vec3f(2.2))*vec3f(.78,.9,.72),yard);
      `,
    };
  }
}
