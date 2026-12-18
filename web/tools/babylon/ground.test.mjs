import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pavementField} from '../../src/babylon/rain-field.js';

test('pavement keeps one physical wear field for road, markings and reflection masks',()=>{
  const size=128,roughness=new Uint8ClampedArray(size*size*4).fill(196);
  const cracks=new Uint8ClampedArray(roughness.length);
  const a=pavementField(size,roughness,cracks);
  assert.deepEqual(a,pavementField(size,roughness,cracks));
  let puddles=0,exposed=0;
  for(let i=0;i<roughness.length;i+=4){
    assert.equal(a.wet[i],a.dry[i]);
    assert.ok(a.wet[i+1]<a.dry[i+1]);
    assert.ok(a.wet[i+2]>a.dry[i+2]);
    assert.equal(a.paint[i+3],255);
    if(a.wet[i+1]<32)puddles++;
    if(a.wet[i+1]>145)exposed++;
  }
  assert.ok(Math.min(puddles,exposed)>.1*size*size);
  assert.ok(puddles < .36*size*size);
  const b=pavementField(size,roughness,cracks.fill(255));
  for(const key of ['wet','dry','pigment','paint']){
    assert.ok(b[key][0]<a[key][0]);
  }
});

test('integral rain toggles the planar pass independently of exposure and surface relief',async t=>{
  const {NullEngine,Scene,Plane,Vector3,PBRMaterial,RawTexture}=await import('@babylonjs/core');
  const {rainfall}=await import('../../src/babylon/rain.js');
  const engine=new NullEngine(),scene=new Scene(engine);
  t.after(()=>{scene.dispose();engine.dispose();});
  const pilot={integral:true,rig:{floor:Plane.FromPositionAndNormal(Vector3.Zero(),Vector3.Down())}};
  const tile=()=>RawTexture.CreateRGBATexture(new Uint8Array([250,192,10,255]),1,1,scene);
  const maps={wet:tile(),dry:tile()};
  const roads=['road','road_concrete'].map((kind,i)=>{
    const mat=new PBRMaterial(kind,scene);
    mat.metadata={pavement:maps};
    mat.bumpTexture=tile();
    return {mat,s:{tint:[.9-.5*i,.94-.5*i,.97-.5*i]}};
  });
  const toggle=rainfall(scene,roads,[0,0,0],[0,-1,0],null,pilot);
  const {width,height}=pilot.mirror.getSize();
  assert.deepEqual([width,height],[1280,720]);
  assert.equal(pilot.mirror.level,.66);
  assert.equal(pilot.mirror.mirrorPlane,pilot.rig.floor);
  const before=scene.textures.length;
  for(const [wet,planar] of [[true,true],[true,false],[false,false],[false,true],[true,true]]){
    toggle(wet,planar);
    for(const {mat,s} of roads){
      assert.equal(mat.reflectionTexture,wet&&planar?pilot.mirror:null);
      assert.equal(mat.metallicTexture,wet?maps.wet:maps.dry);
      assert.equal(mat.bumpTexture.level,wet ? .18 : .65);
      assert.equal(mat.albedoColor.r,s.tint[0]*(wet ? .83 : 1.07));
    }
  }
  assert.equal(scene.textures.length,before);
});
