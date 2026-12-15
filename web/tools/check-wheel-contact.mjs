import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import * as THREE from 'three';
import {roadSampler,wheelPose} from '../src/wheel-contact.js';
import {loadCity,Ground} from '../src/data.js';
import {buildParkedCars} from '../src/props.js';
import {orientParked} from '../src/street-rules.js';
import {loadCarModels,carMaterials} from '../src/cars.js';

const plane=(x,y)=>3+.05*x-.08*y;
const roadAt=roadSampler({
  road_pos:[-5,-5,plane(-5,-5),5,-5,plane(5,-5),-5,5,plane(-5,5),5,5,plane(5,5)],
  road_idx:[0,1,2], road_concrete_idx:[1,2,3]
});
for(const h of [0,.45,Math.PI,Math.PI/2]){
  const pose=wheelPose({roadAt},0,0,h);
  for(const x of [-1.3,1.3]) for(const z of [-.72,.72]){
    const v=new THREE.Vector3(x,0,z).applyEuler(new THREE.Euler(pose.roll,h,pose.pitch,'YZX'));
    assert.ok(Math.abs(v.y+pose.z-plane(v.x,-v.z))<1e-5);
  }
}
assert.equal(roadAt(8,9),undefined);

globalThis.fetch=async path=>new Response(await readFile(new URL(path,import.meta.url)));
globalThis.location={search:''};
carMaterials.plate.map=new THREE.Texture();
const city=await loadCity('../public/assets'),ground=new Ground(city);
ground.roadAt=roadSampler(city.arrays);
const props=JSON.parse(await readFile(new URL('../public/assets/props.json',import.meta.url)));
const models=await loadCarModels();
const cars=orientParked(props.cars,props.network);
const old=buildParkedCars(cars,models,props.stops);
const current=buildParkedCars(cars,models,props.stops,ground);
const before=[], after=[];
let missing=0;
for(const [i,m] of current.entries()){
  if(m.name!=='vehicle-contact') continue;
  const a=m.geometry.attributes.tyreCenter;
  for(let j=0;j<m.count;j++){
    const prev=new THREE.Matrix4(),now=new THREE.Matrix4();
    old[i].getMatrixAt(j,prev);
    prev.elements[13]+=.02;
    m.getMatrixAt(j,now);
    for(const x of [-a.getX(0),a.getX(0)]) for(const z of [-a.getY(0),a.getY(0)]){
      const errors=[prev,now].map(matrix=>{
        const v=new THREE.Vector3(x,0,z).applyMatrix4(matrix);
        return Math.abs(ground.roadAt(v.x,-v.z)-v.y);
      });
      if(!errors.every(Number.isFinite)){missing++;continue;}
      before.push(errors[0]);
      after.push(errors[1]);
    }
  }
}
const mean=errors=>errors.reduce((a,b)=>a+b,0)/errors.length;
const p95=errors=>errors.sort((a,b)=>a-b)[Math.floor(.95*errors.length)];
console.log({measured:after.length,missing,before:mean(before),after:mean(after),p95Before:p95(before),p95After:p95(after)});
assert.ok(after.length>100 && mean(after)<mean(before) && p95(after)<p95(before));
