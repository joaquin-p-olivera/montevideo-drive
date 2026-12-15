import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {TrafficLights} from '../src/traffic.js';
import {plateLines, buildFurniture, buildMedians} from '../src/furniture.js';
import {Ground, loadCity} from '../src/data.js';
import * as THREE from 'three';
const props = JSON.parse(await readFile(new URL('../public/assets/props.json', import.meta.url)));
globalThis.fetch = async path => new Response(await readFile(new URL(path, import.meta.url)));
const city = await loadCity('../public/assets');
const a = city.arrays;
const signals = new TrafficLights(props.lights, a, new Ground(city));
const pavement = new THREE.BufferGeometry();
pavement.setAttribute('position',new THREE.BufferAttribute(a.road_pos,3));
pavement.setIndex([...a.road_idx,...a.road_concrete_idx]);
const surface = new THREE.Mesh(pavement,new THREE.MeshBasicMaterial({side:THREE.DoubleSide}));
const sidewalk = new THREE.BufferGeometry();
sidewalk.setAttribute('position',new THREE.BufferAttribute(a.sidewalk_pos,3));
sidewalk.setIndex(new THREE.BufferAttribute(a.sidewalk_idx,1));
const walk = new THREE.Mesh(sidewalk,surface.material);
const medians = buildMedians(props.medians,new Ground(city));
const ray = new THREE.Raycaster();
function onRoad(x,y) {
  ray.set(new THREE.Vector3(x,y,100),new THREE.Vector3(0,0,-1));
  return ray.intersectObject(surface).length>0;
}
for (const [i,l] of signals.items.entries()) {
  // Test the rendered transforms, independently of the section solver.
  const matrix = new THREE.Matrix4();
  signals.poles.getMatrixAt(i,matrix);
  const pole = new THREE.Vector3().setFromMatrixPosition(matrix);
  assert.ok(!onRoad(pole.x,-pole.z), 'post on carriageway '+i);
  signals.heads.getMatrixAt(i,matrix);
  const head = new THREE.Vector3().setFromMatrixPosition(matrix);
  const normal = new THREE.Vector3(0,0,1).transformDirection(matrix);
  const center = signals.groups.get(l.group);
  if (center.n>1)
    assert.ok((l.x-center.x)*normal.x-(l.y-center.y)*normal.z>0, 'inward face '+i);
  for (const offset of [-.3,0,.3]) {
    const x=head.x+offset*normal.z, y=-head.z+offset*normal.x;
    assert.ok(onRoad(x,y), 'head off carriageway '+i);
    assert.equal(ray.intersectObject(walk).length,0,'head over sidewalk '+i);
    ray.set(new THREE.Vector3(x,100,-y),new THREE.Vector3(0,-1,0));
    assert.equal(ray.intersectObject(medians).length,0,'head over median '+i);
  }
  assert.ok(Math.abs((head.x-pole.x)*normal.x+(head.z-pole.z)*normal.z)<.001);
}
console.log(signals.items.length,'signal heads over pavement, poles off pavement');
assert.equal(signals.items.length,30);   // only junctions with OSM or Mapillary evidence (reference/signal_evidence.json)
assert.equal(signals.groups.size,10);
assert.equal(signals.arms.count,signals.items.length);
for (const t of [0,14,16,17,31,34,130]) {
  signals.update(t);
  for (const [j,l] of signals.items.entries()) {
    const center = signals.groups.get(l.group);
    assert.equal(signals.stateAt(center.x,center.y,[Math.cos(l.heading),Math.sin(l.heading)],t),'green');
    const rgb = signals.lamps.map(m => m.instanceColor.getY(j));
    assert.ok(rgb[0]<.02 && rgb[1]<.02 && rgb[2]>.95);
  }
}
assert.equal(signals.stateAt(10000,10000,[0,1],0),null);
assert.deepEqual(plateLines('AV MCAL FRANCISCO SOLANO LOPEZ'),['Av. Mcal. Fco.', 'Solano López']);
assert.deepEqual(plateLines('PSJE S/D'),[]);
assert.deepEqual(plateLines('CIRC INT SIN DENOM'),[]);
globalThis.document = {createElement:()=>({getContext:()=>({scale(){},fillRect(){},fillText(){}})})};
// No inferred PARE beside the central divider in the signalized approach.
assert.ok(!props.furniture.stops.some(s=>Math.hypot(s.x-66.7,s.y+57.64)<3));
const names = props.furniture.names;
const plates = buildFurniture({names}).find(m => m.name === 'street-name-plates');
const keys = names.flatMap(s=>[s.a,s.b]).filter(n=>plateLines(n).length);
const rows = [...new Set(keys)];
assert.equal(plates.count,134);
for (let i=0; i<plates.count; i++) assert.equal(rows[plates.geometry.attributes.aRow.getX(i)],keys[i]);
console.log(plates.count,'plates on',names.length,'posts');
