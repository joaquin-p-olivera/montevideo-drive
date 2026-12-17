import {test} from 'node:test';
import assert from 'node:assert/strict';
import {profiles,checkProfile,diagnostics} from '../../src/babylon/profiles.js';
import {benchmark} from '../../src/babylon/stress.js';

test('all five GPU loads verify actual extent, traffic and three independent laps',async t=>{
  const old=Object.getOwnPropertyDescriptors(globalThis);
  t.after(()=>{for(const key of ['document','requestAnimationFrame']){
    if(old[key])Object.defineProperty(globalThis,key,old[key]);
    else delete globalThis[key];
  }});
  let now=0;
  globalThis.document={hidden:false};
  globalThis.requestAnimationFrame=callback=>callback(now+=20);
  const engine={name:'fake',present:async()=>{},calls:()=>100,setPose(){},draw(){},gpu:()=>null};
  let distance,resets=0;
  const drive={pose(){},state:()=>({distance})};
  for(const [i,p] of profiles.entries()){
    const sim={drive,engine,step:()=>distance+=.22,reset:()=>{distance=0;resets++;},
      stats:()=>({...p,player:drive.state()})};
    const r=await benchmark(sim,i,{integral:true,fixed:true},()=>{},{});
    assert.equal(r.durationMs,24000);
    assert.equal(r.completed,true);
    assert.equal(r.lapsM.length,3);
    assert.equal(r.p99Ms,20);
    assert.equal(r.gpu,null);
    assert.throws(()=>checkProfile(i,{...p,cars:p.cars-1}));
    assert.throws(()=>checkProfile(i,{...p,width:1280}));
  }
  assert.equal(resets,15);
  assert.equal(diagnostics([10000],[0]).completed,false);
});
