import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {TrafficLights} from '../src/traffic.js';
import {plateLines, buildFurniture} from '../src/furniture.js';
const props = JSON.parse(await readFile(new URL('../public/assets/props.json', import.meta.url)));
const signals = new TrafficLights(props.lights, props.network);
assert.equal(signals.items.length,30);   // only junctions with OSM or Mapillary evidence (reference/signal_evidence.json)
assert.equal(signals.groups.size,10);
assert.ok(signals.arms.count > 0);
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
const names = props.furniture.names;
const plates = buildFurniture({names}).find(m => m.name === 'street-name-plates');
const keys = names.flatMap(s=>[s.a,s.b]).filter(n=>plateLines(n).length);
const rows = [...new Set(keys)];
assert.equal(plates.count,134);
for (let i=0; i<plates.count; i++) assert.equal(rows[plates.geometry.attributes.aRow.getX(i)],keys[i]);
console.log(plates.count,'plates on',names.length,'posts');
