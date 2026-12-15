import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { carMaterials } from './cars.js';

// Original two-axle city bus. Local +X forward, +Z kerb side.
// One merged shell per LOD, including the contrasting belt and door frames.
export function busModel(near) {
  const parts=[], panes=[], white=0xe3e5dc, blue=0x154973, trim=0x23282d;
  function put(g,x,y,z,color) {
    g.translate(x,y,z);
    if(color===null) { panes.push(g); return; }
    const c=new THREE.Color(color);
    const attr=new THREE.BufferAttribute(new Float32Array(g.attributes.position.count*3),3);
    for(let i=0;i<attr.count;i++) attr.setXYZ(i,c.r,c.g,c.b);
    parts.push(g.setAttribute('color',attr));
  }
  function box(x,y,z,w,h,d,color,r=0) {
    const g=near && r ? new RoundedBoxGeometry(w,h,d,1,r) : new THREE.BoxGeometry(w,h,d);
    put(g.index?g.toNonIndexed():g,x,y,z,color);
  }
  box(0,1.99,0,11.78,2.08,2.45,white,.18);
  box(0,1.88,0,11.82,1.57,2.47,trim,.12);
  box(0,.74,0,11.75,.84,1.78,blue);
  box(0,1.13,0,11.79,.095,2.49,0x57bdd0);
  box(0,2.76,0,11.78,.12,2.46,blue);
  box(-.44,3.11,0,3.56,.24,1.72,white,.09);
  const axles=[-3,3];
  for(const side of [-1,1]){
    const z=side*1.24;
    // Three curb-side double doors. Keep the wheel wells open.
    for(const [a,b] of [[-5.82,-3.57],[-2.43,2.43],[3.57,5.82]]) {
      box((a+b)/2,.705,z*.94,b-a,.79,.14,blue);
      box((a+b)/2,.985,z,b-a,.17,.025,white);
    }
    for(const x of axles) {
      const ring=(radius,depth,offset,color,segments)=>{
        const g=new THREE.CylinderGeometry(radius,radius,depth,segments).rotateX(Math.PI/2).toNonIndexed();
        put(g,x,.48,side*offset,color);
      };
      ring(.48,.32,1.09,0x17191b,near?32:12);
      ring(.295,.04,1.25,0xadb0ae,near?24:10);
      if(near){
        ring(.165,.06,1.27,0x545960,16);
        for(let i=0;i<8;i++){
          const t=i*Math.PI/4;
          put(new THREE.CylinderGeometry(.036,.036,.012,8).rotateX(Math.PI/2).toNonIndexed(),
            x+.227*Math.cos(t),.48+.227*Math.sin(t),side*1.274,trim);
        }
      }
    }
    for(let i=0;i<9;i++){
      const x=1.26*(i-4);
      if(side>0 && (i===0||i===4||i===8)){
        box(x,1.45,1.25,1.24,2.31,.045,trim);
        for(const dx of [-.29,.29]) box(x+dx,1.55,1.282,.495,1.93,.022,null);
        box(x,.346,1.274,1.2,.045,.04,0xe9bc46);
      } else {
        box(x,1.91,z,1.18,1.28,.026,null);
        if(near) box(x,2.24,side*1.26,1.18,.033,.022,trim);
      }
    }
    if(near){
      for(let j=0;j<6;j++) box(-.4,3.05+j*.025,side*.87,2.65,.014,.02,trim);
      box(5.58,2.64,side*1.4,.065,.054,.46,trim);
      box(5.59,2.36,side*1.6,.118,.53,.22,trim,.046);
      box(5.526,2.36,side*1.6,.018,.46,.183,null);
      for(const x of [-4,-2,2,4]) box(x,.65,side*1.245,.11,.055,.04,0xff9d23);
    }
    box(side*5.87,.69,0,.12,.72,2.45,blue);
    box(side*5.93,.4,0,.09,.17,2.43,trim);
    for(const s of [-1,1]) box(side*5.95,.76,s*.94,.065,.17,.42,side>0?0xfff2ce:0xd3281e);
  }
  box(5.926,1.79,0,.035,1.34,2.19,null);
  box(-5.926,1.94,0,.035,1.05,2.12,null);
  box(5.935,2.69,0,.07,.366,2.14,0x111414);
  if(near) {
    box(5.956,1.79,0,.016,1.34,.036,trim);
    box(5.962,.765,0,.03,.31,1.24,trim);
    for(let j=0;j<4;j++) box(5.981,.65+j*.072,0,.012,.018,1.18,0x929a9a);
    for(const side of [-1,1]){
      box(5.986,.76,side*.939,.024,.048,.404,0xcdd8d6);
      box(5.985,.76,side*1.163,.02,.16,.07,0xd48627);
      box(5.972,.464,side*.876,.02,.052,.166,0xebe3cd);
      box(5.958,1.28,side*.69,.03,.36,.023,trim);
    }
    box(5.971,.484,0,.012,.131,.52,white);
    box(5.974,.544,0,.015,.022,.52,blue);
    for(let j=0;j<6;j++) box(-5.947,.56+j*.08,0,.04,.032,1.31,trim);
    for(const s of [-1,1]) box(5.96,1.3,s*.53,.02,.024,.85,trim);
  }
  const model=new THREE.Group();
  const shell=new THREE.Mesh(mergeGeometries(parts),carMaterials.body);
  const glass=new THREE.Mesh(mergeGeometries(panes),carMaterials.glass);
  shell.castShadow=shell.receiveShadow=glass.receiveShadow=true;
  model.add(shell,glass);
  return model;
}

export function urbanBus() {
  const bus=new THREE.LOD();
  bus.name="urban-bus";
  const patch=new THREE.PlaneGeometry(12.4,3.16).rotateX(-Math.PI/2).translate(0,.025,0);
  patch.setAttribute('tyreCenter',new THREE.Float32BufferAttribute([3,1.09,3,1.09,3,1.09,3,1.09],2));
  const contact=new THREE.Mesh(patch,carMaterials.contact);
  contact.userData.noAO=true;
  bus.add(contact);
  bus.addLevel(busModel(true),0);
  bus.addLevel(busModel(false),65,.1);
  // Generic destination, no fictional operator, route number or timetable.
  const c=document.createElement('canvas');
  c.width=384; c.height=64;
  const ctx=c.getContext('2d');
  ctx.fillStyle='#101412';ctx.fillRect(0,0,384,64);
  ctx.textAlign='center';ctx.font='bold 53px monospace';ctx.fillStyle='#ffba42';
  ctx.fillText('RIVERA',192,52);
  const map=new THREE.CanvasTexture(c);
  map.colorSpace=THREE.SRGBColorSpace;
  const sign=new THREE.Mesh(new THREE.PlaneGeometry(2,.32),new THREE.MeshBasicMaterial({map}));
  sign.rotation.y=Math.PI/2;
  sign.position.set(5.98,2.69,0);
  bus.add(sign);
  bus.rotation.order='YZX';
  return bus;
}
