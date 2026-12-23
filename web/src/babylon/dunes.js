import { CityMaterial } from './city-material.js';

// R carries the mapped grass weight, G the wet sand tint. Interpolate the
// weights across the 2 m triangles before choosing the final surface.
export class Dunes extends CityMaterial {
  constructor(mat, texture) {
    super(mat, 'Buceo dunes', 181, {}, true, true);
    this.grass = texture('./textures/leafy_grass_diff_1k.jpg');
    mat.roughness = 0.94;
  }
  getClassName() {
    return 'BuceoDunes';
  }
  getSamplers(list) {
    list.push('duneGrass');
  }
  getActiveTextures(list) {
    list.push(this.grass);
  }
  isReadyForSubMesh() {
    return this.grass.isReady();
  }
  bindForSubMesh(buffer) {
    buffer.setTexture('duneGrass', this.grass);
  }
  chunks(stage) {
    if (stage !== 'fragment') return null;
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `
        var duneGrassSampler: sampler;
        var duneGrass: texture_2d<f32>;
      `,
      CUSTOM_FRAGMENT_BEFORE_LIGHTS: `
        let beachP: vec2f =fragmentInputs.vPositionW.xz;
        let lawn: f32 =fragmentInputs.vColor.r;
        let grains: vec3f =textureSample(albedoSampler,albedoSamplerSampler,vec2f(
          dot(beachP,vec2f(.093,.072)),dot(beachP,vec2f(-.072,.093)))).rgb;
        let blades: vec3f =textureSample(duneGrass,duneGrassSampler,beachP*.31).rgb;
        let dunePatch: vec3f =textureSample(duneGrass,duneGrassSampler,vec2f(
          dot(beachP,vec2f(.026,-.033)),dot(beachP,vec2f(.033,.026)))).rgb;
        let coarse: f32 =dot(dunePatch,vec3f(.25,.6,.15));
        // Same humidity bands as grass.js, anchored in survey metres.
        let metre: vec2f =beachP-vec2f(116.,188.);
        let swale: f32 =.5+.29*sin(dot(metre,vec2f(.34,.19)))+.21*sin(dot(metre,vec2f(-.23,.61)));
        let straw: f32 =smoothstep(.19,.87,swale+.87*(coarse-.57));
        let grassBase: vec3f =mix(vec3f(.044,.099,.029),vec3f(.164,.153,.056),straw);
        let cover: f32 =smoothstep(.035,.92,lawn+2.1*(blades.g-.55)*lawn*(1.-lawn));
        let turf: vec3f =grassBase*clamp(.08+1.55*blades.g,.52,1.48);
        let drySand: vec3f =mix(albedoTexture.rgb,grains,.43);
        // Fade into saturated sand at the tide line using the measured
        // ground elevation. The extra grain breaks up the 2 m raster edge.
        let height: f32 =fragmentInputs.vPositionW.y+15.+.11*(grains.g-.5);
        let runnel: f32 =sin(dot(beachP,vec2f(.86,1.35))+.87*sin(beachP.x*.64));
        let moist: f32 =1.-smoothstep(.04,.74,height+.053*runnel);
        let sediment: vec3f =pow(drySand,vec3f(2.2))*vec3f(1.18,1.045,.86)*fragmentInputs.vColor.g
          *mix(vec3f(1.),vec3f(.41,.48,.53),moist);
        normalW=normalize(normalW+vec3f(grains.r-.5,0.,grains.g-.5)*(.19-.14*moist));
        surfaceAlbedo=mix(sediment*(1.+.042*runnel*moist),turf,cover);
      `,
      CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: `
        #ifdef REFLECTION
        finalRadianceScaled*=.69+1.43*moist*(1.-cover);
        #endif
      `,
    };
  }
}
