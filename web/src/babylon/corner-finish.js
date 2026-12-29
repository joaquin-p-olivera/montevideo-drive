import { CityMaterial } from './city-material.js';

const masonry = ['brick', 'plaster', 'wall', 'lime', 'plinth', 'columns', 'trim', 'flashing'];

// The two projections deliberately have different orientations and periods.
// Preserve the source UVs for the registered cracks, slab joints and mortar.
// Sample before the distance test so mip derivatives also work on its edge.
export function wearLayer(kind, dryGround = false) {
  const street = kind === 'road' || kind === 'road_concrete';
  const walk = kind === 'sidewalk' || kind === 'retail-paving';
  const curb = kind === 'curb';
  const facade = masonry.includes(kind);
  if (!street && !walk && !curb && !facade) return null;
  const projection = facade
    ? `
    let facingZ: bool = abs(geometricNormalW.z)>abs(geometricNormalW.x);
    let plane: vec2f = vec2f(select(pos.z,pos.x,facingZ),pos.y);
    let broadUV: vec2f = plane*vec2f(.15,.048);
    let slope: vec3f = select(vec3f(0.,1.,1.),vec3f(1.,1.,0.),facingZ);`
    : `
    let plane: vec2f = pos.xz;
    let broadUV: vec2f = plane*.043;
    let slope: vec3f = vec3f(1.,0.,1.);`;
  const finish = street
    ? `
    let gutter: f32 = min(abs(station.x-100.4),abs(station.y+6.9));
    let rut: f32 = min(abs(abs(station.x-102.35)-.84),abs(abs(station.y+4.7)-.84));
    let runoff: f32 = 1.-smoothstep(.04,.65+.35*stone,gutter);
    let rubber: f32 = 1.-smoothstep(.02,.47+.21*stone,rut);
    let dust: vec3f = mix(vec3f(.89,.96,1.08),vec3f(1.16,1.07,.97),broad.r);
    tint = dust*(1.22 + .8*stone + .96*bed - .32*runoff - .17*rubber);`
    : walk
      ? `
    let cement: vec3f = mix(vec3f(.96,1.04,1.08),vec3f(1.38,1.22,1.04),broad.r);
    tint = cement*(1.06+.73*stone+.65*bed);`
      : curb
        ? `
    let scuff: f32 = smoothstep(.19,.62,fine.r+.42*bed);
    let turn: f32 = (1.-smoothstep(5.,9.,abs(station.x-99.)))*(1.-smoothstep(6.,10.,abs(station.y+15.)));
    tint=mix(vec3f(1.),vec3f(1.15,.24,.17),turn*(.54+.46*scuff)${dryGround ? '*(1.-tataWear)' : ''})*(1.+.65*stone);`
        : `
    // Stretch the low band vertically without stretching the surface pores.
    let rain: f32 = (1.-smoothstep(.12,.44,broad.r+.16*stone))*.25;
    tint=vec3f(1.04,1.015,.97)*(1.+.43*bed+.54*stone-rain);`;
  return `{
  let pos: vec3f = fragmentInputs.vPositionW;
  let cityXY: vec2f = (pos.xz-vec2f(82.27766,71.87003))*vec2f(1.,-1.);
  let station: vec2f = vec2f(dot(cityXY,vec2f(-.59271852,.80540968)),dot(cityXY,vec2f(.80540968,.59271852)));
  let vicinity: f32 = 1.-smoothstep(29.,48.,length(station-vec2f(95.,-21.)));
  ${projection}
  let fineUV: vec2f = vec2f(.8*plane.x+.6*plane.y,.8*plane.y-.6*plane.x)*${street ? '.116' : '.208'};
  let broad: vec3f = textureSample(mineralField,mineralFieldSampler,broadUV).rgb;
  let fine: vec3f = textureSample(mineralField,mineralFieldSampler,fineUV).rgb;
  if(vicinity>0.){
    let bed: f32 = broad.r-.5;
    let stone: f32 = fine.r-.5;
    var tint: vec3f = vec3f(1.);
    ${finish}
    surfaceAlbedo*=mix(vec3f(1.),max(tint,vec3f(.19)),vicinity);
    let localSlope: vec2f = fine.gb-vec2f(.5);
    let g: vec2f = vec2f(.8*localSlope.x-.6*localSlope.y,.6*localSlope.x+.8*localSlope.y);
    let grad: vec3f = g.${facade ? 'xyx' : 'xyy'}*slope;
    #ifndef REFLECTIONMAP_PLANAR
    normalW=normalize(normalW-${street ? '.34' : '.24'}*vicinity*(grad-geometricNormalW*dot(geometricNormalW,grad)));
    #endif
  }
}`;
}

class CornerWear extends CityMaterial {
  constructor(mat, field) {
    super(mat, 'Rivera weathering', 198, {}, true, true);
    this.field = field;
  }
  getClassName() {
    return 'RiveraWear';
  }
  getSamplers(list) {
    list.push('mineralField');
  }
  getActiveTextures(list) {
    list.push(this.field);
  }
  bindForSubMesh(buffer) {
    buffer.setTexture('mineralField', this.field);
  }
  chunks(stage) {
    if (stage === 'fragment')
      return {
        CUSTOM_FRAGMENT_DEFINITIONS: 'var mineralFieldSampler: sampler; var mineralField: texture_2d<f32>;',
        CUSTOM_FRAGMENT_BEFORE_LIGHTS: wearLayer(
          this._material.name,
          !!this._material.pluginManager?.getPlugin('Dry ground')
        ),
      };
  }
}

export function cornerFinish(mat, texture) {
  if (wearLayer(mat.name)) {
    const field = texture('./textures/rivera/minerals.jpg');
    field.gammaSpace = false;
    new CornerWear(mat, field);
  }
  if (mat.name === 'shop-glass') {
    mat.alpha = 0.41;
    mat.metallic = 0.12;
    mat.environmentIntensity = 1.36;
    mat.albedoColor.set(0.56, 0.7, 0.75);
  }
  if (mat.name === 'window' || mat.name === 'residential-pane') {
    mat.environmentIntensity = 1.54;
    mat.specularIntensity = 1;
  }
  if (mat.name === 'shop-recess') mat.emissiveColor.set(0.43, 0.41, 0.37);
  if (mat.name === 'corner-print') {
    mat.roughness = 0.91;
    mat.emissiveTexture = mat.albedoTexture;
    mat.emissiveColor.set(0.12, 0.111, 0.098);
  }
  if (mat.name === 'lime' || mat.name === 'plinth') {
    mat.metallicTexture = texture('./textures/concrete_pavement_rough_1k.jpg');
    mat.useRoughnessFromMetallicTextureAlpha = false;
    mat.useRoughnessFromMetallicTextureGreen = true;
    mat.useMetallnessFromMetallicTextureBlue = false;
  }
}
