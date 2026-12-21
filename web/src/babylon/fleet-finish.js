import { MaterialPluginBase, ShaderLanguage } from '@babylonjs/core';

// Keep lenses and registrations in the same trim draw. Use the simulation's
// persistent tile, not the compacted instance number that changes at LOD boundaries.
export class FleetFinish extends MaterialPluginBase {
  constructor(mat, finish) {
    super(mat, 'Fleet lenses', 184, {}, true, true);
    this.finish = finish;
  }
  getClassName() {
    return 'BuceoFleetFinish';
  }
  isCompatible(language) {
    return language === ShaderLanguage.WGSL;
  }
  getAttributes(list) {
    list.push('fleetPart', 'fleetSerial');
  }
  getSamplers(list) {
    list.push('fleetAtlas');
  }
  getUniforms() {
    return { ubo: [{ name: 'fleetNight', size: 1, type: 'float' }] };
  }
  bindForSubMesh(buffer) {
    buffer.setTexture('fleetAtlas', this.finish.atlas);
    buffer.updateFloat('fleetNight', this.finish.lights);
  }
  getCustomCode(stage) {
    if (stage === 'vertex')
      return {
        CUSTOM_VERTEX_DEFINITIONS: `
 attribute fleetPart: vec3f;
 attribute fleetSerial: f32;
 varying fleetDetail: vec4f;`,
        CUSTOM_VERTEX_MAIN_END: `
 let serial=abs(vertexInputs.fleetSerial)-1.;
 let tile=vec2f(serial%8.,15.-floor(serial/8.));
 let label=(tile+mix(vec2f(.018),vec2f(.982),vertexInputs.fleetPart.xy))/vec2f(8.,16.);
 vertexOutputs.fleetDetail=vec4f(label,vertexInputs.fleetPart.z,step(0.,vertexInputs.fleetSerial));`,
      };
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `
 varying fleetDetail: vec4f;
 var fleetAtlasSampler: sampler;
 var fleetAtlas: texture_2d<f32>;`,
      CUSTOM_FRAGMENT_BEFORE_LIGHTS: `
 let lens=fragmentInputs.fleetDetail;
 let registration=textureSample(fleetAtlas,fleetAtlasSampler,lens.xy).rgb;
 if(lens.z>2.5){surfaceAlbedo=pow(registration,vec3f(2.2));}
 `,
      CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: `
 if(lens.z>.5 && lens.z<2.5){
 let lampTint=select(vec3f(.82,.015,.004),vec3f(1.,.9,.72),lens.z>1.5);
 finalDiffuse+=lampTint*lens.w*uniforms.fleetNight*(.25+.85*max(surfaceAlbedo.r,surfaceAlbedo.g));
 }
 `,
    };
  }
}
