import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {NullEngine,Scene,Mesh} from '@babylonjs/core';
import {CAR_TYPES,carContact} from '../../src/carmodels.js';
import {rig} from '../../src/babylon/blocks.js';
import {assembleHero} from '../../src/babylon/hero.js';

test('GT sedan fits the existing axles, casts and steers without extra v3 shells',async()=>{
  const data=await readFile(new URL('../../public/models/hero-sedan.glb',import.meta.url));
  const {scene:model}=await new GLTFLoader().parseAsync(data.buffer.slice(data.byteOffset,data.byteOffset+data.length),'');
  const engine=new NullEngine(),scene=new Scene(engine);
  try{
    const {sedan}=CAR_TYPES;
    const {axles}=carContact(sedan);
    const pilot={instances:[],start:{axles,radius:sedan.r}};
    const chassis=rig(scene,pilot);
    const casters=new Set();
    const shadow={removeShadowCaster:m=>casters.delete(m),addShadowCaster:m=>casters.add(m)};
    for(const kind of ['contact','car-plate','car-paint','wheel','hub','cabin','seals']){
      const m=new Mesh(kind,scene);
      chassis.parent(m);
      if(kind!=='contact')casters.add(m);
    }
    const car=assembleHero(model,scene,pilot,shadow);
    assert.ok(car.triangles>25000);
    assert.equal(scene.getMeshByName('car-paint'),null);
    assert.ok(scene.getMeshByName('car-plate'));
    assert.ok(scene.getMeshByName('contact'));
    // The mirror used by sedan.js is centred at 1.276 m under the raked glass.
    assert.ok(scene.getMeshByName('cabin').scaling.y*(1.276+.065/2)<1.29);
    assert.equal(scene.meshes.filter(m=>m.name.startsWith('wheel')||m.name.startsWith('hub')).length,0);
    assert.ok(casters.has(scene.getMeshByName('GT paint')));
    assert.ok(!casters.has(scene.getMeshByName('GT glass')));
    assert.ok(![...casters].some(m=>m.isDisposed()));
    const tyres=scene.meshes.filter(m=>m.name.startsWith('GT tyre'));
    assert.equal(tyres.length,4);
    const player={x:-116,y:188,z:15,roll:0,pitch:0,steer:0,heading:0,distance:0};
    chassis.place(player,0,1);
    for(const tyre of tyres){
      tyre.computeWorldMatrix(true);
      assert.ok(Math.abs(tyre.getBoundingInfo().boundingBox.minimumWorld.y)<.00001);
      assert.equal(Math.abs(tyre.parent.position.x),axles[0]);
    }
    chassis.place({...player,steer:1,distance:1},1,1);
    for(const {parent:axle} of tyres){
      const expected=(axle.position.x>0?.43:0)+(axle.position.z<0?Math.PI:0);
      assert.equal(axle.rotation.y,expected);
    }
    assert.ok(tyres.every(t=>Math.abs(t.parent.rotation.z)>3));
    const rear=scene.getMeshByName('GT rear').material.emissiveColor;
    const day=rear.r;
    car.night(true);
    assert.ok(rear.r>4*day&&rear.r<=1);
    car.night(false);
    assert.equal(rear.r,day);
  }finally{engine.dispose();}
});
