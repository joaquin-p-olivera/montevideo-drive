import { CityMaterial } from './city-material.js';

// Survey metres along Solano and Rivera. Work in the existing material
// passes so repairs cannot float on the sloping walk or fight its depth.
export function wearLayer(kind) {
  const street = kind === 'road' || kind === 'road_concrete';
  const walk = kind === 'sidewalk' || kind === 'retail-paving';
  const curb = kind === 'curb';
  if (!street && !walk && !curb && !['trim', 'flashing', 'plinth', 'lime', 'columns'].includes(kind))
    return null;
  const treatment = street
    ? `
    // Asphalt darkens in the wheel tracks and where runoff gathers.
    let gutter: f32 = min(abs(station.x-100.4),abs(station.y+6.9));
    let rut: f32 = min(abs(abs(station.x-102.35)-.84),abs(abs(station.y+4.7)-.84));
    let runoff: f32 = 1.-smoothstep(.04,.58+.32*fleck,gutter);
    let rubber: f32 = 1.-smoothstep(.02,.39,rut);
    tint = vec3f(1.07,1.045,1.)*(1.-.24*runoff-.12*rubber+.055*cloud);
  `
    : walk
      ? `
    // Align replaced slabs with each frontage. Break up the tiled scan
    // with expansion gaps, stained margins and occasional pale patches.
    let across: vec2f = select(station,station.yx,station.y> -10.5);
    let slab: vec2f = across*vec2f(.74,.51);
    let id: vec2f = floor(slab);
    let hash: f32 = fract(173.72*sin(dot(id,vec2f(21.31,7.75))));
    let edge: vec2f = abs(fract(slab)-vec2f(.5));
    let seam: f32 = smoothstep(.483,.499,max(edge.x,edge.y))*closeUp;
    let soil: f32 = smoothstep(.45,1.45,cloud+.36*fleck);
    let repair: f32 = smoothstep(.77,.81,hash);
    tint = mix(vec3f(1.43,1.26,1.08),vec3f(.94,.99,1.04),repair);
    tint *= (.88+.24*hash-.12*seam-.28*soil);
  `
      : curb
        ? `
    let scuff: f32 = smoothstep(-.8,.48,cloud+fleck);
    let turn: f32 = (1.-smoothstep(5.,9.,abs(station.x-99.)))*(1.-smoothstep(6.,10.,abs(station.y+15.)));
    tint=mix(vec3f(1.),vec3f(1.15,.24,.17),turn*(.54+.46*scuff));
  `
        : `
    let u: f32 = select(station.y,station.x,abs(station.x-94.)>abs(station.y+11.));
    let h: f32 = fragmentInputs.vPositionW.y;
    let streak: f32 = sin(u*9.2+sin(17.9*u)+.32*h)+.5*sin(u*42.5+.61*h);
    let rain: f32 = smoothstep(.18,1.48,streak)*(.12+.19*smoothstep(2.4,5.6,h));
    let base: f32 = (1.-smoothstep(.42,1.25,h+.1*cloud))*.31;
    tint=vec3f(1.04,1.02,.99)*(1.-rain-base+.061*cloud+.044*fleck);
  `;
  return `{
  let cityXY: vec2f = (fragmentInputs.vPositionW.xz-vec2f(82.27766,71.87003))*vec2f(1.,-1.);
  let station: vec2f = vec2f(dot(cityXY,vec2f(-.59271852,.80540968)),dot(cityXY,vec2f(.80540968,.59271852)));
  let vicinity: f32 = 1.-smoothstep(29.,48.,length(station-vec2f(95.,-21.)));
  if(vicinity>0.){
    let closeUp: f32 = 1.-smoothstep(9.,25.,length(scene.vEyePosition.xyz-fragmentInputs.vPositionW));
    let cloud: f32 = sin(station.x*1.6+sin(station.y*2.4))+.55*sin(station.y*3.4+station.x*2.);
    let fleck: f32 = closeUp*sin(61.*station.x+sin(station.y*52.))*sin(station.y*19.);
    var tint: vec3f = vec3f(1.);
    ${treatment}
    let patina: vec3f = mix(vec3f(1.),tint,vicinity);
    finalDiffuse*=patina;
    #ifdef REFLECTION
    finalIrradiance*=patina;
    #endif
  }
}`;
}

class CornerWear extends CityMaterial {
  constructor(mat) {
    super(mat, 'Rivera weathering', 198, {}, true, true);
  }
  getClassName() {
    return 'RiveraWear';
  }
  chunks(stage) {
    if (stage === 'fragment')
      return { CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: wearLayer(this._material.name) };
  }
}

export function cornerFinish(mat, texture) {
  if (wearLayer(mat.name)) new CornerWear(mat);
  if (mat.name === 'shop-glass') {
    mat.alpha = 0.31;
    mat.metallic = 0.19;
    mat.albedoColor.set(0.56, 0.7, 0.75);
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
