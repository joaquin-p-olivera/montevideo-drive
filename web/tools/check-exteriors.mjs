import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {buildHouses} from '../src/houses.js';

globalThis.document = {createElement:()=>({getContext:()=>new Proxy({}, {get:()=>()=>{}})})};
const props = JSON.parse(await readFile(new URL('../public/assets/props.json', import.meta.url)));
const houses = buildHouses(props.houses);
for (const mesh of houses) assert.ok(mesh.geometry.attributes.position.array.every(Number.isFinite));
const [wall] = buildHouses({fences:[[0,0,1,3,0,1.3,0,1,1,1]],gates:[],garages:[]});
const {position:p,normal:n} = wall.geometry.attributes;
assert.ok(n.getZ(0)*p.getZ(0)>0 && n.getZ(6)*p.getZ(6)>0);
assert.ok(n.getX(12)<0 && n.getX(18)>0 && n.getY(24)>.98);
for (const key of ['gates','garages']) {
  const items = props.houses[key];
  const [mesh] = buildHouses({fences:[],gates:[],garages:[],[key]:items});
  const pos = mesh.geometry.attributes.position;
  items.forEach(([x,y,z,angle,w],i)=>{
    // pipeline/houses.py encodes the outward normal as (sin a, -cos a).
    for (const j of [6*i,6*i+1]) {
      const dx=pos.getX(j)-x, dy=-pos.getZ(j)-y;
      assert.ok(Math.abs(dx*Math.sin(angle)-dy*Math.cos(angle)-(key==='gates'?0:.04))<.0001);
      assert.ok(Math.abs(Math.abs(dx*Math.cos(angle)+dy*Math.sin(angle))-w/2)<.0001);
    }
  });
}

const {buildBuildingDetails} = await import('../src/bdetails.js');
const d = props.bdetails;
const details = buildBuildingDetails(d);
assert.equal(details.length,9);
for (const m of details) {
  assert.ok(m.isInstancedMesh && m.instanceMatrix.array.every(Number.isFinite));
  for (const a of Object.values(m.geometry.attributes)) assert.ok(a.array.every(Number.isFinite));
  if (m.material.vertexColors) assert.equal(m.geometry.attributes.color.count,m.geometry.attributes.position.count);
}
for (const type of [0,1]) {
  const keys = new Set(d.doors.filter(p=>p[4]===type).map(p=>p.join(',')));
  const [frame,leaf] = details.slice(type*2,type*2+2);
  assert.equal(frame.count,keys.size);
  assert.deepEqual(frame.instanceMatrix.array,leaf.instanceMatrix.array);
}
