import {MaterialPluginBase,ShaderLanguage} from '@babylonjs/core';

// R carries the mapped grass weight, G the wet sand tint. Interpolate the
// weights across the 2 m triangles before choosing the final surface.
export class Dunes extends MaterialPluginBase {
  constructor(mat,texture){
    super(mat,'Buceo dunes',181,{},true,true);
    this.grass=texture('./textures/leafy_grass_diff_1k.jpg');
    mat.roughness=.94;
  }
  isCompatible(language){return language===ShaderLanguage.WGSL;}
  getSamplers(list){list.push('duneGrass');}
  getActiveTextures(list){list.push(this.grass);}
  isReadyForSubMesh(){return this.grass.isReady();}
  bindForSubMesh(buffer){buffer.setTexture('duneGrass',this.grass);}
  getCustomCode(stage){
    if(stage!=='fragment')return null;
    return {
      CUSTOM_FRAGMENT_DEFINITIONS:`
        var duneGrassSampler: sampler;
        var duneGrass: texture_2d<f32>;
      `,
      CUSTOM_FRAGMENT_BEFORE_LIGHTS:`
        let beachP=fragmentInputs.vPositionW.xz;
        let lawn=fragmentInputs.vColor.r;
        let grains=textureSample(albedoSampler,albedoSamplerSampler,vec2f(
          dot(beachP,vec2f(.093,.072)),dot(beachP,vec2f(-.072,.093)))).rgb;
        let blades=textureSample(duneGrass,duneGrassSampler,beachP*.31).rgb;
        let dunePatch=textureSample(duneGrass,duneGrassSampler,vec2f(
          dot(beachP,vec2f(.026,-.033)),dot(beachP,vec2f(.033,.026)))).rgb;
        let coarse=dot(dunePatch,vec3f(.25,.6,.15));
        let straw=smoothstep(.41,.66,coarse+.16*(dunePatch.r-dunePatch.g));
        let grassBase=mix(vec3f(.051,.106,.024),vec3f(.195,.157,.048),straw);
        let cover=smoothstep(.08,.94,lawn+1.65*(blades.g-.5)*lawn*(1.-lawn));
        let turf=grassBase*clamp(.22+1.5*blades.g,.48,1.48);
        let drySand=mix(albedoTexture.rgb,grains,.43);
        let sediment=pow(drySand,vec3f(2.2))*vec3f(1.14,1.02,.9)*fragmentInputs.vColor.g;
        surfaceAlbedo=mix(sediment,turf,cover);
      `
    };
  }
}
