import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { loadTiled } from '../exterior.js';
import { displayBays } from './display.js';

// Local metres in the surveyed TaTa frame. The plinth, canopy and window
// reveals follow the existing openings, leaving their glass and signs free.
export function surfaces(scene, glazing) {
  const openings=glazing.userData.shopOpenings;
  const anchor=openings[displayBays(openings).indexOf(true)];
  if(!anchor) throw Error('Missing Solano display datum');
  const base=anchor.position[1]-1.65;
  const frame=new THREE.Group();
  frame.name='Rivera lab · exterior finishes';
  frame.position.set(-33.72234-.59271852*94-.80540968*29,base,-116.12997-.80540968*94+.59271852*29);
  frame.rotation.y=Math.atan2(.59271852,.80540968);
  const concrete=new THREE.MeshStandardMaterial({
    map:loadTiled('concrete_pavement_diff'),normalMap:loadTiled('concrete_pavement_nor',false),
    roughnessMap:loadTiled('concrete_pavement_rough',false),roughness:.92,
    normalScale:new THREE.Vector2(.53,.53),color:0x989895
  });
  const render=new THREE.MeshStandardMaterial({
    map:loadTiled('clay_plaster_diff'), normalMap:loadTiled('clay_plaster_nor',false),
    normalScale:new THREE.Vector2(.45,.45),roughness:.81
  });
  // Remove the warm cast of the raw clay scan (linear RGB mean .171, .102, .041).
  render.color.setRGB(.53/.171,.52/.102,.48/.041);
  const alloy=new THREE.MeshStandardMaterial({color:0x59616b,metalness:.58,roughness:.36});
  const trim=new THREE.MeshStandardMaterial({color:0x27282b,metalness:.32,roughness:.52});
  const batches=new Map();
  function strip(side,material,x,y,z,w,h,d) {
    const g=new THREE.BoxGeometry(w,h,d);
    const uv=g.attributes.uv;
    for(let i=0;i<uv.count;i++) {
      uv.setXY(i,(x+w*uv.getX(i))/1.8,(y+h*uv.getY(i))/1.8);
    }
    g.translate(x,y,-z);
    if(side) g.rotateY(-Math.PI/2).translate(18,0,0);
    if(!batches.has(material)) batches.set(material,[]);
    batches.get(material).push(g);
  }
  // On the side the coordinate starts at the corner and runs toward Verdi.
  for(const side of [false,true]){
    const face=(...args)=>strip(side,...args);
    const start=side ? 0 : 3.7, end=side ? 10 : 18;
    const bays=side ? [[.55,1.9],[2.45,4.15],[4.7,7.4],[7.95,9.45]]
                    : [[6.7,8],[8.55,11.3],[11.85,14.6],[15.15,17.45]];
    let left=side ? start : 6.15;
    for(const [a,b] of [...bays,[end,end]]) {
      if(a>left) face(render,(left+a)/2,1.66,.102,a-left-.009,2.47,.018);
      if(a===end) break;
      face(alloy,(a+b)/2,.426,.142,b-a,.038,.17);
      for(const x of [a+.021,b-.021]) face(trim,x,1.64,.17,.044,2.39,.061);
      face(trim,(a+b)/2,2.81,.173,b-a,.073,.064);
      left=b;
    }
    const from=side ? start : 6.15;
    for(let x=from;x<end;x+=1.2) {
      const w=Math.min(1.2,end-x);
      face(concrete,x+w/2,.244,.105,w-.008,.34,.022);
    }
    // Flashing at the drip line, panel joints and the deep return in shadow.
    face(trim,(start+end)/2,2.852,.14,end-start,.078,.15);
    face(alloy,(start+end)/2,2.88,.727,end-start,.042,.043);
    for(let x=start+.86;x<end;x+=1.85) face(trim,x,2.858,.41,.011,.013,.56);
    // Narrow folds within the surveyed parapet, leaving the existing ribs.
    for(let x=start+.25;x<end-.09;x+=.28) face(alloy,x,4.787,.157,.053,2.04,.048);
  }
  for(const [mat,list] of batches) {
    const mesh=new THREE.Mesh(mergeGeometries(list),mat);
    mesh.receiveShadow=true;
    frame.add(mesh);
    for(const item of list) item.dispose();
  }
  scene.add(frame);
}
