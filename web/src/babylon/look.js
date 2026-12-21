import {roadPoint} from './district.js';

export const sun=[-.7,.67,-.12];
export const probe='./textures/quarry_01_1k.hdr';
const diffuse=key=>'./textures/'+key+'_diff_1k.jpg';
const normal=key=>'./textures/'+key+'_nor_1k.jpg';
const finishes={
  'distant-city':[.9,0,[.87,.92,1]],
  'distant-land':[.96,0,[.16,.17,.14]],
  'open-water':[.32,.055,[.025,.093,.113]],
  verge:[1,0,[1,1,1],'leafy_grass'],
  ground:[.93,0,[.78,.8,.82],'concrete_tiles'],
  wall:[.85,0,[1.8,1.9,2.1],'concrete_pavement'],
  roof:[.92,0,[.32,.33,.34]],
  curb:[.76,0,[.9,.85,.82],'concrete_pavement'],
  sidewalk:[.66,0,[1.32,1.26,1.2],'concrete_tiles'],
  mark:[.58,.02,[.83,.83,.8]],
  road:[.2,.33,[.92,.96,1],'asphalt_02'],
  road_concrete:[.16,.36,[.38,.42,.49],'gravel_concrete'],
  tower:[.48,.07,[1.23,1.18,1.1]],
  plinth:[.88,0,[1,1,1],'concrete_pavement'],
  lime:[.85,0,[1,1,1],'clay_plaster'],
  flashing:[.32,.62],
  trim:[.5,.32],
  display:[.17,.25,[1.5,1.5,1.5]],
  window:[.14,.35,[1,1,1]],
  store:[.105,.53,[2,2.2,2.3]],
  metal:[.36,.44],
  wire:[.7,.28,[.035,.03,.028]],
  brick:[.79,0,[3.2,4.3,4.9],'brick_wall_02'],
  plaster:[.89,0,[5.2,8.4,20.2],'clay_plaster'],
  columns:[.83,0,[1.7,1.7,1.7],'gravel_concrete'],
  'car-paint':[.225,.56,[.77,.8,.84]],
  'car-body':[.44,.23],
  'car-glass':[.095,.49,[.08,.135,.18]],
  'car-front':[.19,.37],
  'car-rear':[.21,.27],
  'car-plate':[.48,.12],
};
export function surface({kind,map}) {
  const [roughness,metallic,tint=[1,1,1],scan]=finishes[kind]||[.72,0];
  const street=kind==='road'||kind==='road_concrete';
  return {kind,roughness,metallic,tint,street,coat:kind==='car-paint',
    map:map||(scan&&diffuse(scan)),alpha:kind.startsWith('leaves'),
    normal:street?normal('asphalt_02'):scan&&scan!=='gravel_concrete'&&scan!=='leafy_grass'?normal(scan):null};
}

export const poses=[
  ['Rivera',[-2.7,-2.65,1.48],[4.15,2.94,1.31],49],
  ['Sedán',[6.8,-2.45,1.28],[3.16,2.6,1.19],43],
  ['Comercios',[-4,-2.6,1.13],[2.55,5,1.65],53],
  // Same horizontal position and heading as the March 2026 Rivera photo.
  ['Vereda',[-4.13,2.66,1.68],[9.435,6.12,1.68],56]
];
export function shot(i,t=0) {
  const [,eye,aim,fov]=poses[i];
  return {eye:roadPoint(eye[0]+t,eye[1],eye[2]),aim:roadPoint(...aim),fov:fov*Math.PI/180};
}

export const reflectors=s=>s.street||s.coat||['car-glass','store','window','display'].includes(s.kind);
export const casts=s=>!s.street&&!['ground','mark','sky','contact'].includes(s.kind);
