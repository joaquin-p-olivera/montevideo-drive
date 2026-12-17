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
  const b=pavementField(size,roughness,cracks.fill(255));
  for(const key of ['wet','dry','pigment','paint']){
    assert.ok(b[key][0]<a[key][0]);
  }
});
