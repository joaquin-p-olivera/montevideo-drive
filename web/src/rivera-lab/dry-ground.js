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
  let tile: vec2f = survey*(6./1.85);
  let edge: vec2f = abs(fract(tile+.5)-.5)*(1.85/6.);
  let gap: f32 = min(edge.x,edge.y);
  let rim: f32 = 1.-smoothstep(.003,.011+pixel,gap);
  let tileJoint: f32 = (1.-smoothstep(.0015,.0035+pixel,gap))*.006/(.006+pixel);
  let batch: vec2f = floor(tile/vec2f(10.,7.));
  let lot: f32 = fract(52.982*fract(dot(batch,vec2f(.06711,.00584))));
  let stain: f32 = 1.-smoothstep(.02,.35+.11*grain,abs(verge));
  finish=mix(vec3f(.49,.46,.405),vec3f(1.24,1.30,1.37),lot);
  finish*=1.-.34*stain+.16*grain+.27*rim-.72*tileJoint;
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
  bindForSubMesh(buffer) {
    buffer.updateFloat('dryFinish', +this.dry);
  }
  chunks(stage) {
    if (stage !== 'fragment') return null;
    const [finish, lo, hi] = treatments[this._material.name];
    return {
      CUSTOM_FRAGMENT_BEFORE_LIGHTS: `
      ${finish === kerb ? 'var tataWear: f32 = 0.;' : ''}
      {
        ${footprint}
        let pixel: f32 = max(.0005,length(fwidth(survey))*.5);
        if(weight>0.){
          let second: bool = border1>border0;
          let sd: vec2f = select(sd0,sd1,second);
          // Left and right edges diverge slightly over a block.
          let banks: vec4f = select(vec4f(${floats(sections[0].curb)}),vec4f(${floats(sections[1].curb)}),second);
          let verge: f32 = abs(sd.y)-dot(select(banks.xy,banks.zw,sd.y>0.),vec2f(1.,sd.x));
          let grain: f32 = sin(sd.x*113.+sd.y*91.+3.*sin(sd.y*43.))*sin(sd.y*137.-sd.x*49.)*(1.-smoothstep(.006,.024,pixel));
          var finish: vec3f = vec3f(1.);
          ${finish}
          surfaceAlbedo*=mix(vec3f(1.),finish,weight);
        }
      }`,
      CUSTOM_FRAGMENT_UPDATE_METALLICROUGHNESS: `{
        ${footprint}
        metallicRoughness.g=mix(metallicRoughness.g,clamp(metallicRoughness.g,${lo},${hi}),weight);
      }`,
    };
  }
}
