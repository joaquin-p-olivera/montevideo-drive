import test from 'node:test';
import assert from 'node:assert/strict';
import {navigationSave,navigationState} from '../../src/babylon/navigation-state.js';

test('navigation keeps identity, a parked car, and the real route origin in drone mode',()=>{
  let car={x:12,y:30,z:8,heading:.4,speed:4,collided:false};
  let player={...car,mode:'drive'},walker=null;
  const state=navigationState({drive:{state:()=>({...car})},explore:{state:()=>({...player}),walker:()=>walker},
    pilot:{actors:{vehicles:[]},start:{shape:'sedan'}}});
  const origin=state.car.pos;
  assert.equal(state.getMode(),'car');
  car={...car,x:40,collided:true};
  assert.equal(state.sample(),true);
  assert.equal(state.car.pos,origin);
  assert.equal(origin.x,40);
  walker={pos:{x:43,y:31},heading:.3};
  player={mode:'walk',heading:.6};
  state.sample();
  assert.equal(state.car.parked,true);
  assert.equal(state.foot.camera.yaw,.6);
  player={mode:'drone',heading:.8,x:167,y:188,z:42};
  state.sample();
  assert.equal(state.drone.pos.x,167);
  assert.equal(state.foot.walker.pos.x,43);
  assert.equal(state.launch(),state.car);
  assert.equal(state.car.pos.x,40);
});

test('independent WebGPU ledger round-trips validated trips without touching Three.js or test mode',()=>{
  const memory=new Map([['montevideo-drive:game:v1','stable']]);
  const storage=()=>({getItem:k=>memory.get(k),setItem:(k,v)=>memory.set(k,v)});
  const params=new URLSearchParams();
  const save=navigationSave(params,storage);
  const snapshot={mode:'car',car:{x:22,y:31,heading:.3},quality:'high',vehicle:'sedan',weather:'wet',hour:null,
    taxi:{trips:1,lastId:1,balance:99},
    taxiTrip:{id:2,pickup:'Rivera',dropoff:'Verdi',origin:{x:4,y:5},occupied:false,incidents:0,elapsed:0}};
  assert.ok(save.write(snapshot));
  assert.deepEqual(navigationSave(params,storage).saved.taxiTrip,snapshot.taxiTrip);
  assert.equal(memory.get('montevideo-drive:game:v1'),'stable');
  assert.equal(navigationSave(new URLSearchParams('test'),storage).saved,null);
  assert.equal(navigationSave(params,()=>{throw Error()}).write(snapshot),false);
});
