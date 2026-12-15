import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {buildHouses} from '../src/houses.js';

globalThis.document = {createElement:()=>({getContext:()=>new Proxy({}, {get:(_,key)=>key==='createLinearGradient' ? ()=>({addColorStop(){}}) : ()=>{}})})};
const props = JSON.parse(await readFile(new URL('../public/assets/props.json', import.meta.url)));
const houses = buildHouses(props.houses);
for (const mesh of houses) assert.ok(mesh.geometry.attributes.position.array.every(Number.isFinite));
const low = buildHouses({fences:[[0,0,1,3,0,1.3,4,.83,.76,.45,.61]],gates:[],garages:[]});
assert.equal(low.length,1);
low[0].geometry.computeBoundingBox();
assert.ok(Math.abs(low[0].geometry.boundingBox.max.y-1.91)<1e-5);
const [wall] = buildHouses({fences:[[0,0,1,3,0,1.3,0,1,1,1]],gates:[],garages:[]});
const {position:p,normal:n} = wall.geometry.attributes;
assert.ok(n.getZ(0)*p.getZ(0)>0 && n.getZ(6)*p.getZ(6)>0);
assert.ok(n.getX(12)<0 && n.getX(18)>0 && n.getY(24)>.98);
// Independently check the endpoints against the exported fence lines.
// Gaps can occur where a parcel ends or a section is too short to export.
const fenceEnds = props.houses.fences.flatMap(([ax,ay,,bx,by])=>[[ax,ay],[bx,by]]);
function gap(x,y) {
  let best = Infinity;
  for (const point of fenceEnds) {
    const dx=x-point[0], dy=y-point[1];
    best=Math.min(best,dx*dx+dy*dy);
  }
  return Math.sqrt(best);
}
const gaps = [], previous = [];
for (const key of ['gates','garages']) {
  const items = props.houses[key];
  const [mesh] = buildHouses({fences:[],gates:[],garages:[],[key]:items});
  const pos = mesh.geometry.attributes.position;
  items.forEach(([x,y,z,angle,w],i)=>{
    // pipeline/houses.py encodes the outward normal as (sin a, -cos a).
    for (const j of [6*i,6*i+1]) {
      const dx=pos.getX(j)-x, dy=-pos.getZ(j)-y;
      if (key === 'gates') {
        gaps.push(gap(x+dx,y+dy));
        previous.push(gap(x+dx,y-dy));
      }
      assert.ok(Math.abs(dx*Math.sin(angle)-dy*Math.cos(angle)-(key==='gates'?0:.04))<.0001);
      assert.ok(Math.abs(Math.abs(dx*Math.cos(angle)+dy*Math.sin(angle))-w/2)<.0001);
    }
  });
}

const median = values => {
  const sorted = [...values].sort((a,b)=>a-b);
  const mid = sorted.length/2;
  return (sorted[mid-1]+sorted[mid])/2;
};
const matched = gaps.filter(d=>d<=.03).length;
assert.ok(matched/gaps.length>.93 && median(gaps)<.01);
console.log('Gate endpoints within 3 cm:', matched, '/', gaps.length,
  'median offset (m):',median(previous).toFixed(4),'->',median(gaps).toFixed(4));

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

// Outward normals on both sides, crown and end caps of a sloping hedge.
const [hedge] = buildHouses({fences:[[0,0,1,3,0,1.3,2,1,1,1]], gates:[], garages:[]});
const {normal:hn,color:hc} = hedge.geometry.attributes;
assert.ok(hn.getZ(0)>.99 && hn.getZ(24)<-.99 && hn.getY(12)>.98);
const caps=hn.count-24;
assert.ok(hn.getX(caps)<-.99 && hn.getX(caps+3)>.99);
assert.ok(caps>30 && caps%30===0);
assert.equal(hedge.material.bumpMap,hedge.material.map);
const hp=hedge.geometry.attributes.position;
for(let j=30; j<caps; j+=30){
  assert.equal(hp.getY(j-28),hp.getY(j+5));
  assert.equal(hp.getX(j-28),hp.getX(j+5));
}
assert.ok(hc.getX(12)>hc.getX(0));
