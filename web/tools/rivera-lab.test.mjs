import assert from 'node:assert/strict';
import {test} from 'node:test';
import {crownGeometry} from '../src/props.js';
import {secondaryForks} from '../src/rivera-lab/foliage.js';
import {displayBays} from '../src/rivera-lab/display.js';

test('Rivera forks preserve wind anchors, clearance and the crown envelope',()=>{
  for(const shape of ['round','column','spreading','spire']){
    const g=crownGeometry(true,shape);
    const extended=secondaryForks(g);
    const {position,spray}=extended.attributes;
    assert.equal(extended.index.count-g.index.count,480);
    for(let i=g.attributes.position.count;i<position.count;i++){
      assert.ok(Math.abs(position.getY(i))<=1);
      assert.ok(Math.hypot(position.getX(i),position.getZ(i))<=1.00001);
      assert.equal(spray.getW(i),spray.getW(i-g.attributes.position.count));
    }
    assert.ok(extended.index.array.every(i=>i<position.count));
  }
});

test('Solano display excludes neighbouring panes, frosted glass and doors',()=>{
  function opening(s,t,height=2.3,display=true){
    return {height,display,position:[
      -33.72234-.59271852*s+.80540968*t,1.65,-116.12997-.80540968*s-.59271852*t]};
  }
  assert.deepEqual(displayBays([opening(94,-19),opening(90,-11),opening(94,-28),
    opening(94,-15,2.8),opening(94,-18,2.3,false)]),[true,true,false,false,false]);
});
