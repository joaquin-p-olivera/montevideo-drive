import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {Mesh,Scene,NullEngine} from '@babylonjs/core';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {createDrive} from '../../src/babylon/drive.js';
import {createActors} from '../../src/babylon/actors.js';
import {decodeCity,Ground} from '../../src/data.js';
import {TrafficLights} from '../../src/traffic.js';
import {vehicleContact} from '../../src/vehicle-contact.mjs';
import {roadSampler} from '../../src/wheel-contact.js';

const file=path=>readFile(new URL('../../public/'+path,import.meta.url));
const asset=async name=>JSON.parse(await file('assets/'+name+'.json'));

test('WebGPU actors use the local GLBs, walkways, signals and directed traffic',async t=>{
  const loaded=[];
  t.mock.method(GLTFLoader.prototype,'loadAsync',async function(path){
    const bytes=await file(path);
    const gltf=await this.parseAsync(Uint8Array.from(bytes).buffer,'');
    loaded.push(path);
    return gltf;
  });
  const engine=new NullEngine();
  t.after(()=>engine.dispose());
  const scene=new Scene(engine);
  const props=await asset('props');
  const city=decodeCity(await asset('city'),String(await file('assets/city.b64.txt')));
  const ground=new Ground(city);
  ground.roadAt=roadSampler(city.arrays);
  const lights=new TrafficLights(props.lights,city.arrays,ground);
  // Babylon caches the matrices returned by thinInstanceGetWorldMatrices.
  // Inspect the live upload buffer instead, just as the backend does.
  const instanceBuffers=t.mock.method(Mesh.prototype,'thinInstanceSetBuffer');
  const actors=await createActors(scene,city,ground,props,lights);
  const player={x:-113.4,y:187.66,z:15,heading:.559,speed:0};
  const {vehicles}=actors;
  const poses=()=>vehicles.map(({x,y,heading})=>[x,y,heading]);
  const person=scene.getMeshByName('npc-person');
  const posesBuffer=instanceBuffers.mock.calls.find(call=>call.this===person&&call.arguments[0]==='matrix').arguments[1];
  const position=()=>posesBuffer.slice(12,15);
  assert.equal(loaded.length,3);
  for(const level of [0,1,2]){
    actors.update(0,player,level);
    // Even empty batches must retain the instanced shader variant when
    // scene readiness is rechecked after changing the population.
    for(const mesh of scene.meshes)assert.ok(mesh.hasThinInstances,mesh.name);
    const stats=actors.stats();
    assert.equal(stats.cars,[4,8,14][level]);
    assert.equal(stats.people,[8,20,40][level]);
    assert.equal(vehicles.length,stats.cars);
    assert.ok(stats.near && stats.far && stats.visiblePeople);
    assert.equal(lights.stateAt(-97.92,201.6,[.85,.53],0)===null,false);
    assert.equal(lights.items.find(l=>l.group===34&&l.axis===0).state,'green');
    assert.ok(vehicles.every(v=>v.driver.edge.rules.direction!=='unknown'));
    const before=poses(),walker=position();
    assert.ok(Math.abs(walker[0]-7)<1 && Math.abs(walker[2]-2)<1);
    for(let tick=0;tick<90;tick++){
      actors.update(1/30,player,level);
      assert.ok(vehicles.every(v=>!vehicleContact(player.x,player.y,player.heading,v)));
    }
    assert.notDeepEqual(poses(),before);
    assert.notDeepEqual(position(),walker);
    actors.reset();
    actors.update(0,player,level);
    assert.deepEqual(poses(),before);
    assert.deepEqual(position(),walker);
  }
  const drive=createDrive(city,ground,{x:-113.429369435,y:187.6618306634,heading:.559});
  drive.setVehicles(vehicles);
  const accelerate=new Set(['KeyW']),turn=new Set(['KeyD']);
  for(const level of [0,1,2]){
    actors.reset();
    drive.reset();
    actors.update(0,drive.state(),level);
    for(let tick=0;tick<520;tick++){
      drive.step(1/60,tick>=104&&tick<188 ? turn : accelerate);
      const state=drive.state();
      actors.update(1/60,state,level);
      assert.ok(!state.collided,'Contact at tick '+tick+' on level '+level);
      assert.ok(vehicles.every(v=>!vehicleContact(state.x,state.y,state.heading,v)));
    }
    const {x,y}=drive.state();
    assert.ok(Math.hypot(x+34.42,y-116.59)<2,'Arrive at Verdi');
  }
  actors.reset();
  actors.update(0,player,2);
  const blocking=vehicles[0];
  actors.reset();
  actors.update(0,{...player,x:blocking.x,y:blocking.y},2);
  assert.ok(!vehicles.includes(blocking));
  for(const mesh of scene.meshes){
    assert.ok(mesh.getVerticesData('position').every(Number.isFinite));
    assert.ok(mesh.getVerticesData('color').every(Number.isFinite));
    assert.ok(mesh.getIndices().every(i=>i<mesh.getTotalVertices()));
  }
});
