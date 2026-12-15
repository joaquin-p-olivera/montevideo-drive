import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Pedestrians } from '../src/pedestrians.js';

const crowd = new Pedestrians([[[0,0,0],[100,0,0]]], 4);
const camera = new THREE.PerspectiveCamera();
const recycled = crowd._shin, m = new THREE.Matrix4(), c = new THREE.Color();
assert.equal(crowd.meshes.length,8);
const first = crowd.people[0];
first.s = 30;
first.pause = 2;
let lift = 0;
for (let tick=0; tick<90; tick++) {
  crowd.update(1/60,tick/60,camera);
  assert.equal(crowd._shin,recycled);
  assert.equal(first.s,30);
  for (const mesh of crowd.meshes) assert.ok(mesh.instanceMatrix.array.every(Number.isFinite));
  crowd.people.forEach((person,i)=>{
    let lowest = Infinity;
    for(let j=2*i; j<2*i+2; j++){
      crowd.feet.getColorAt(j,c);
      assert.equal(c.getHex(),person.shoes);
      crowd.feet.getMatrixAt(j,m);
      const sole = m.elements[13] - .081 * person.scale;
      assert.ok(sole >= 0);
      if (i===0) assert.ok(sole<.02);
      lowest = Math.min(lowest,sole);
      lift = Math.max(lift,sole);
    }
    assert.ok(lowest<.02);
  });
}
assert.ok(lift>.10);
console.log('Pedestrian stance, swing, pause, instancing and matrix reuse OK');
