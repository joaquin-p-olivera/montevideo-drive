import assert from 'node:assert/strict';
import {FrameMeter,DynamicResolution,initialScale} from '../src/frame-budget.js';

const meter=new FrameMeter();
for(let i=0;i<7;i++) meter.sample(1/12);
assert.ok(Math.abs(meter.latest.fps-12)<.001);
assert.ok(Math.abs(meter.latest.meanMs-1000/12)<.01);
meter.reset();
for(const dt of [0,.01,.01,.01,.01,.5]) meter.sample(dt);
assert.equal(meter.latest.p95Ms,500);
assert.equal(meter.latest.frames,5);
assert.equal(initialScale(2,1920,1080),1);
assert.equal(initialScale(2,960,540),2);
assert.equal(initialScale(1,960,540),1);

let ratio=2, changes=0;
const renderer={getPixelRatio:()=>ratio,setPixelRatio:r=>{ratio=r;}};
const composer={setPixelRatio:r=>{assert.equal(r,ratio);changes++;}};
const budget=new DynamicResolution(renderer,composer,2,true);
function run(seconds,fps) {
  for(let i=0;i<seconds*fps;i++) budget.update(1/fps);
}
run(1,10);
budget.update(.001);
assert.equal(ratio,1.5);
assert.equal(changes,1);
run(7,10);
assert.equal(ratio,.55);
budget.reset();
run(2,60);
assert.equal(ratio,.55);
run(1,60);
assert.ok(ratio>.55);
const before=ratio;
run(5,40);
assert.equal(ratio,before);
run(120,60);
assert.equal(ratio,2);
console.log('Unclamped frame intervals, p95, pixel budget and gradual recovery OK');
