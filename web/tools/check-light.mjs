import assert from 'node:assert/strict';
import * as THREE from 'three';
import { skyObstruction } from '../src/block-light.js';
import { streetReflections } from '../src/street-reflections.js';

const n=33, mid=16*n+16;
const ground = {
  w:66,h:66,nx:n,ny:n,cell:2,heightAt:()=>5,
  height:new Float32Array(n*n).fill(5),roofTop:new Uint8Array(n*n),
};
assert.equal(skyObstruction(ground).image.data[4*mid],0);
// Walls 8 m above the local street on two sides of the observer.
for (let i=0;i<n;i++) for (const x of [14,18]) ground.roofTop[n*i+x]=13;
const [low,middle,top,elevation] = skyObstruction(ground).image.data.slice(4*mid,4*mid+4);
assert.ok(low>100 && low<200);
assert.deepEqual([middle,top,elevation],[0,0,20]);

// Exercise the real cube camera and the face scheduler without a GPU.
const faces=[];
const renderer = {
  coordinateSystem:THREE.WebGLCoordinateSystem, xr:{enabled:false},
  getRenderTarget:()=>null, getActiveCubeFace:()=>0, getActiveMipmapLevel:()=>0,
  setRenderTarget(target,face) {this.target=target; this.face=face;},
  render(scene,camera) {
    assert.ok(camera.isPerspectiveCamera && this.target.isWebGLCubeRenderTarget);
    faces.push(this.face);
  },
};
const atmosphere = {
  sun:new THREE.DirectionalLight(), hemi:new THREE.HemisphereLight(), sunDir:new THREE.Vector3(0,1,0),
};
const cars = {body:new THREE.MeshStandardMaterial(),glass:new THREE.MeshStandardMaterial(),paint:new THREE.MeshPhysicalMaterial()};
const update = streetReflections(ground,atmosphere,{value:0},[new THREE.Group()],[],cars,new THREE.Mesh());
const shader={...THREE.ShaderLib.standard,uniforms:{}};
cars.glass.onBeforeCompile(shader);
const map=shader.uniforms.blockReflection;
const sky = new THREE.Texture();
const camera = new THREE.PerspectiveCamera();
const tick=()=>update(renderer,camera,sky,false);
tick();
assert.deepEqual(faces,[0,1,2,3,4,5]);
faces.length=0;
tick();
assert.equal(faces.length,0);
const initial=map.value;
camera.position.x=10;
for (let i=0;i<5;i++) {
  tick();
  assert.equal(map.value,initial);
  assert.equal(renderer.target,null);
}
tick();
assert.deepEqual(faces,[0,1,2,3,4,5]);
assert.notEqual(map.value,initial);
faces.length=0;
camera.position.x=19;
tick();
camera.position.x=-30;
tick();
assert.deepEqual(faces,[0,0,1,2,3,4,5]);
faces.length=0;
update(renderer,camera,new THREE.Texture(),false);
assert.deepEqual(faces,[0,1,2,3,4,5]);
console.log('Horizon, partial refresh, teleport and sky change OK');
