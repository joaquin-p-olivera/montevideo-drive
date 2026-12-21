import { MaterialPluginBase, ShaderLanguage } from '@babylonjs/core';

export const wallKinds = new Set([
  'wall',
  'brick',
  'plaster',
  'lime',
  'plinth',
  'columns',
  'tower',
  'boundary',
  'roller',
  'garage',
  'fieldstone',
  'ribs',
  'slips',
  'boards',
]);

// The street texture uses RGB only for light. Store terrain height in
// quarter metres in a separate copy so the original canopy mask survives.
export function wallField(out, source, height) {
  out.set(source);
  for (let i = 0; i < height.length; i++)
    out[i * 4 + 3] = Math.max(0, Math.min(255, Math.round(height[i] * 4)));
  return out;
}

export class WallBounce extends MaterialPluginBase {
  constructor(mat, state) {
    super(mat, 'Pavement bounce', 186, {}, true, true);
    this.state = state;
  }
  getClassName() {
    return 'BuceoWallBounce';
  }
  isCompatible(language) {
    return language === ShaderLanguage.WGSL;
  }
  getSamplers(list) {
    list.push('wallField');
  }
  getActiveTextures(list) {
    list.push(this.state.texture);
  }
  getUniforms() {
    return { ubo: [{ name: 'wallGrid', size: 4, type: 'vec4' }] };
  }
  bindForSubMesh(buffer) {
    const { ground, texture, gain } = this.state;
    buffer.setTexture('wallField', texture);
    buffer.updateFloat4('wallGrid', 1 / ground.w, 1 / ground.h, gain, 0);
  }
  getCustomCode(stage) {
    if (stage !== 'fragment') return null;
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `
        var wallFieldSampler: sampler;
        var wallField: texture_2d<f32>;
      `,
      CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: `
        let grid = uniforms.wallGrid;
        let baseUV = vec2f(.5) + (fragmentInputs.vPositionW.xz - vec2f(116.,188.))*grid.xy;
        let groundY = textureSampleLevel(wallField,wallFieldSampler,baseUV,0.).a*63.75;
        let wallH = max(0.,fragmentInputs.vPositionW.y+15.-groundY);
        let streetDir = select(-normalW,normalW,dot(normalW,viewDirectionW)>0.);
        let reflected = textureSampleLevel(wallField,wallFieldSampler,baseUV + 2.3*streetDir.xz*grid.xy,0.).rgb;
        let contact = mix(.56,1.,smoothstep(0.,.74,wallH));
        let falloff = (1.-smoothstep(.1,8.,wallH))*(1.-abs(normalW.y));
        finalDiffuse = (finalDiffuse + reflected*grid.z*surfaceAlbedo*falloff)*contact;
        #ifdef REFLECTION
          finalIrradiance *= contact;
        #endif
      `,
    };
  }
}
