import { ShaderLanguage } from '@babylonjs/core';
import { CityMaterial } from '../babylon/city-material.js';

// Survey metres: east, north, heading from east. Maintenance cuts are
// authored examples, not observations or changes to street geometry.
export const sections = [
  {
    origin: [-111.71, 192.99],
    heading: 0.559,
    span: [-53, 5],
    curb: [5.72, 0.0066, 5.254, 0],
    cut: [-13, 1.56, 4.7, 1.52],
  },
  {
    origin: [-212.29, 129.87],
    heading: -1.02,
    span: [10, 94],
    curb: [2.66, 0.005, 2.948, -0.0013],
    cut: [46.5, -0.45, 2.6, 1.09],
  },
];
const floats = (values) => values.map((x) => x.toFixed(7)).join(',');
function frame({ origin, heading, span, curb }, i) {
  return `
  let delta${i}: vec2f = survey-vec2f(${floats(origin)});
  let axis${i}: vec2f = vec2f(${floats([Math.cos(heading), Math.sin(heading)])});
  let sd${i}: vec2f = vec2f(dot(delta${i},axis${i}),dot(delta${i},vec2f(axis${i}.y,-axis${i}.x)));
  let border${i}: f32 = min(${(Math.max(curb[0], curb[2]) + 3.6).toFixed(2)}-abs(sd${i}.y),min(sd${i}.x-(${span[0].toFixed(1)}),${span[1].toFixed(1)}-sd${i}.x));`;
}
const footprint = `
  let survey: vec2f = (fragmentInputs.vPositionW.xz-vec2f(116.,188.))*vec2f(1.,-1.);
  ${sections.map(frame).join('')}
  let weight: f32 = uniforms.dryFinish*smoothstep(0.,2.4,max(border0,border1));`;

// Evaluate derivatives before branching. Fade subpixel sealant,
// pits and joints into the registered mipmapped scans as the GT recedes.
const asphalt = `
  let cut: vec4f = select(vec4f(${floats(sections[0].cut)}),vec4f(${floats(sections[1].cut)}),second);
  let offset: vec2f = sd-cut.xy;
  let brokenEdge: f32 = .039*sin(7.*sd.x+11.*sd.y)+.013*sin(37.*sd.y-43.*sd.x)+.023*grain;
  let outside: vec2f = abs(offset+vec2f(.12*offset.y,.028*offset.x))-.5*cut.zw;
  let edge: f32 = max(outside.x,outside.y)+brokenEdge;
  let infill: f32 = 1.-smoothstep(-pixel,pixel,edge);
  let pitch: f32 = (1.-smoothstep(.016,.035+pixel,abs(edge)))*.05/(.05+pixel);
  let tyre: f32 = 1.-smoothstep(.05,.33,abs(abs(sd.y-cut.y)-.79));
  let gutter: f32 = 1.-smoothstep(.04,.39+.09*grain,abs(verge));
  let matrixTint: vec3f = mix(vec3f(.67,.72,.79),vec3f(.30,.345,.41),infill);
  finish = matrixTint*(1.-.78*pitch)*(1.-.12*tyre-.44*gutter+.12*grain);
`;
// Only the TaTa side of Rivera. Share the station and joint width across
// the horizontal stone and its vertical face. Fade out towards the crossing.
const course = `
  let tata: f32 = (1.-smoothstep(4.,8.,abs(sd.x+3.)))*(1.-smoothstep(.2,.42,abs(sd.y-5.254)));
  let seam: f32 = abs(fract(sd.x*.8+.5)-.5)*1.25;
  let cutAge: f32 = fract(floor(sd.x*.8+.5)*.61803);
  let widthJoint: f32 = .012+tata*(.012*cutAge-.003);
  let joint: f32 = (1.-smoothstep(.005,widthJoint+pixel,seam))*widthJoint/(widthJoint+pixel);
`;
const slabs = `
  let tile: vec2f = fragmentInputs.vAlbedoUV*18.;
  let edge: vec2f = abs(fract(tile+.5)-.5)*(1.85/6.);
  let gap: f32 = min(edge.x,edge.y);
  let rim: f32 = 1.-smoothstep(.003,.011+pixel,gap);
  let tileJoint: f32 = (1.-smoothstep(.0015,.0035+pixel,gap))*.006/(.006+pixel);
  let batch: vec2f = floor(tile/vec2f(10.,7.));
  let lot: f32 = fract(52.982*fract(dot(batch,vec2f(.06711,.00584))));
  let stain: f32 = 1.-smoothstep(.02,.35+.11*grain,abs(verge));
  finish=mix(vec3f(.86,.84,.81),vec3f(1.10,1.12,1.15),lot);
  finish*=1.-.34*stain+.16*grain+.27*rim-.72*tileJoint;
  // TaTa only, between the cracked slab and the broken paving. The atlas
  // already shades the joints. Ease their second dark edge as they recede,
  // leaving the close bevel, the wear mesh and its roughness map intact.
  if(!second && sd.y>0. && sd.x> -14.5 && sd.x< -4.3){
    let ends: f32 = min(sd.x+14.5,-4.3-sd.x);
    let apron: f32 = smoothstep(0.,.68,ends)*(1.-smoothstep(2.45,3.1,verge));
    let farJoint: f32 = smoothstep(.008,.038,pixel);
    let jointLift: f32 = farJoint*(.52*tileJoint+.32*rim);
    // A worn course beside the curb collects silt unevenly. The cleaner
    // run in front of the shop retains the material of the original lots.
    let wash: f32 = .5+.5*sin(1.61*sd.x+.74*lot);
    let silt: f32 = 1.-smoothstep(.17,.42+.36*wash,verge);
    let age: vec3f = mix(vec3f(.97,.94,.90),vec3f(1.04,1.03,1.01),lot);
    finish=mix(finish,finish*age*(1.+jointLift)*(vec3f(1.)-silt*vec3f(.15,.21,.27)),apron);
  }
  let cap: f32 = 1.-smoothstep(.134,.15+pixel,abs(verge)+.022*grain);
  ${course}
  let crown: vec3f = mix(vec3f(1.76,1.68,1.59),vec3f(1.51,1.52,1.49),tata);
  finish=mix(finish,crown*(1.-.86*joint+.13*grain),cap);
`;
const kerb = `
  ${course}
  // The original corner and block passes each paint the same return.
  // Leave intermittent pigment at the crown instead of two solid coats.
  let stoneAge: f32 = fract(floor(sd.x*.8)*.61803);
  tataWear=weight*tata*(.78+.2*stoneAge);
  // promenade.js maps the vertical 15 cm face into the first twelfth of V.
  var lip: f32 = 0.;
  #ifdef ALBEDO
  lip=smoothstep(.71,.97,fragmentInputs.vAlbedoUV.y*12.+.065*grain);
  let face: f32 = smoothstep(.07,.32,fragmentInputs.vAlbedoUV.y*12.);
  let bevel: f32 = lip+tata*face*(1.-lip)*(.31+.08*stoneAge+.05*grain);
  normalW=normalize(normalW+vec3f(0.,1.,0.)*weight*bevel*(1.15-.75*joint));
  #endif
  let chip: f32 = smoothstep(.58,.9,grain)*lip;
  finish=vec3f(2.35,2.22,2.12)*(1.+.34*lip-.36*chip+.18*grain)*(1.-.72*joint);
`;
const paint = `
  let fleck: f32 = smoothstep(.48,.82,grain);
  finish=vec3f(1.16,1.13,1.02)*(1.-.52*fleck);
`;
const treatments = {
  road: [asphalt, 0.72, 0.9],
  road_concrete: [asphalt, 0.72, 0.9],
  sidewalk: [slabs, 0.62, 0.83],
  curb: [kerb, 0.7, 0.89],
  mark: [paint, 0.52, 0.73],
};

export class DryGround extends CityMaterial {
  constructor(mat) {
    super(mat, 'Dry ground', 195, {}, true, true);
    this.dry = true;
  }
  getClassName() {
    return 'DryGround';
  }
  getUniforms() {
    return { ubo: [{ name: 'dryFinish', size: 1, type: 'float' }] };
  }
  getSamplers(list) {
    if (this.damage) list.push('walkWear');
  }
  getActiveTextures(list) {
    if (this.damage) list.push(this.damage);
  }
  bindForSubMesh(buffer) {
    if (this.damage) buffer.setTexture('walkWear', this.damage);
    buffer.updateFloat('dryFinish', +this.dry);
  }
  getCustomCode(stage, language) {
    const code = super.getCustomCode(stage, language);
    // One fragment-local mask for both PBR hooks. Babylon evaluates the
    // reflectivity function after BEFORE_LIGHTS, in a separate scope.
    if (code && this.damage)
      code.CUSTOM_FRAGMENT_DEFINITIONS +=
        language === ShaderLanguage.WGSL ? 'var<private> walkMortar: f32;' : 'float walkMortar;';
    return code;
  }
  chunks(stage) {
    if (stage !== 'fragment') return null;
    const [finish, lo, hi] = treatments[this._material.name];
    const center = (model) => {
      const site = this.sites.find((s) => s.model === model);
      return floats([site.station, site.offset]);
    };
    // Never sample the original wear paving. Only the fracture and infill
    // masks modify the common surface, in both dry and wet conditions.
    const damage = this.damage
      ? `
      walkMortar=0.;
      let gapPoint:vec2f=sd0-vec2f(${center('broken')});
      #ifdef VERTEXCOLOR
      if(abs(gapPoint.x)<.601 && abs(gapPoint.y)<.301 && fragmentInputs.vColor.r>fragmentInputs.vColor.g*1.2){
        let gritUV:vec2f=vec2f(.62,.5)+gapPoint*vec2f(.29,.56);
        let grit:f32=textureSampleLevel(walkWear,walkWearSampler,gritUV,0.).b;
        surfaceAlbedo=vec3f(.23,.202,.163)*fragmentInputs.vColor.g*(.18+1.32*grit);
      }
      #endif
      let patchSide:bool=border1>border0;
      let q:vec2f=select(sd0-vec2f(${center('slab')}),sd1-vec2f(${center('patch')}),patchSide)/vec2f(2.4,1.2);
      let lod:f32=max(0.,log2(max(.001,pixel*210.)));
      if(max(abs(q.x),abs(q.y))<.49){
        let wear:vec3f=textureSampleLevel(walkWear,walkWearSampler,vec2f(.5)+vec2f(q.x,-q.y)*vec2f(.97,.94),lod).rgb;
        if(patchSide){
          walkMortar=smoothstep(.1,.93,wear.g);
          let cement: vec3f=mix(vec3f(.046,.055,.060),vec3f(.126,.123,.112),uniforms.dryFinish);
          let grout: vec3f=cement*(.42+1.05*wear.b);
          surfaceAlbedo=mix(surfaceAlbedo,grout,walkMortar)*(1.-1.4*walkMortar*(1.-walkMortar));
          normalW=normalize(mix(normalW,geometricNormalW,walkMortar));
        }else{
          surfaceAlbedo*=1.-.82*smoothstep(.03,.80,wear.r);
        }
      }
    `
      : '';
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: this.damage
        ? 'var walkWearSampler: sampler; var walkWear: texture_2d<f32>;'
        : '',
      CUSTOM_FRAGMENT_BEFORE_LIGHTS: `
      ${finish === kerb ? 'var tataWear: f32 = 0.;' : ''}
      {
        ${footprint}
        let pixel: f32 = max(.0005,length(fwidth(survey))*.5);
        ${damage}
        if(weight>0.){
          let second: bool = border1>border0;
          let sd: vec2f = select(sd0,sd1,second);
          // Left and right edges diverge slightly over a block.
          let banks: vec4f = select(vec4f(${floats(sections[0].curb)}),vec4f(${floats(sections[1].curb)}),second);
          let verge: f32 = abs(sd.y)-dot(select(banks.xy,banks.zw,sd.y>0.),vec2f(1.,sd.x));
          let grain: f32 = sin(sd.x*113.+sd.y*91.+3.*sin(sd.y*43.))*sin(sd.y*137.-sd.x*49.)*(1.-smoothstep(.006,.024,pixel));
          var finish: vec3f = vec3f(1.);
          ${finish}
          surfaceAlbedo*=mix(vec3f(1.),finish,weight${this.damage ? '*(1.-walkMortar)' : ''});
        }
      }`,
      ...(finish === slabs && {
        // A thin film follows the tile faces. Recessed joints break the
        // highlight, including at grazing angles. Antialias in tile space.
        // No tile pattern is projected onto the Donizetti repair.
        CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: `
        #ifdef ALBEDO
        {
          let pavingUV: vec2f = fragmentInputs.vAlbedoUV*18.;
          let filterUV: vec2f = max(vec2f(.001),fwidth(pavingUV));
          let distanceUV: vec2f = abs(fract(pavingUV+.5)-.5);
          let seamUV: vec2f = (1.-smoothstep(vec2f(.005),.036+filterUV,distanceUV))*.052/(.052+filterUV);
          let infillMask: f32 = ${this.damage ? 'walkMortar' : '0.'};
          let groutUV: f32 = max(seamUV.x,seamUV.y)*(1.-infillMask);
          let filmWeight: f32 = 1.-uniforms.dryFinish;
          let glossGain: f32 = mix(1.,.57-.49*groutUV-.35*infillMask,filmWeight);
          finalDiffuse *= 1.-.4*groutUV*filmWeight;
          #ifdef REFLECTION
            finalIrradiance *= 1.-.4*groutUV*filmWeight;
            finalRadianceScaled *= glossGain;
          #endif
          #ifdef SPECULARTERM
            finalSpecularScaled *= glossGain;
          #endif
        }
        #endif`,
      }),
      CUSTOM_FRAGMENT_UPDATE_METALLICROUGHNESS: `{
        ${footprint}
        metallicRoughness.g=mix(metallicRoughness.g,clamp(metallicRoughness.g,${lo},${hi}),weight);
        ${
          this._material.name === 'road_concrete'
            ? `
        // Rivera only. Let wet aggregate scatter the reflection between
        // pools. Leave the centre line, gutter and standing water alone.
        let laneFilm: f32 = smoothstep(.25,1.15,sd0.y)*(1.-smoothstep(3.8,4.9,sd0.y));
        let dampLane: f32 = laneFilm*smoothstep(0.,4.,border0)*(1.-uniforms.dryFinish);
        let aggregate: f32 = 1.-smoothstep(.035,.105,metallicRoughness.r);
        metallicRoughness.g+=dampLane*aggregate*max(0.,.68-metallicRoughness.g);
        `
            : ''
        }
        ${
          this.damage
            ? `
        metallicRoughness.g=mix(metallicRoughness.g,mix(.66,.81,uniforms.dryFinish),walkMortar);
        #if defined(REFLECTIVITY) && defined(AOSTOREINMETALMAPRED)
        outParams.ambientOcclusionColor=mix(outParams.ambientOcclusionColor,vec3f(.94),walkMortar);
        #endif
        `
            : ''
        }
      }`,
    };
  }
}
