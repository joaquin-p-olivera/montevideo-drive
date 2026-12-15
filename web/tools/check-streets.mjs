import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {streetRules, allowsTravel} from '../src/street-rules.js';
const {network} = JSON.parse(await readFile(new URL('../public/assets/props.json',import.meta.url)));
const rows=network.map(streetRules);
const expected = new Map([
  ['AV GRAL RIVERA',45], ['AV MCAL FRANCISCO SOLANO LOPEZ',45],
  ['RBLA REPUBLICA DE CHILE',60], ['BV JOSE BATLLE Y ORDOÑEZ',60],
]);
for (const [name,speed] of expected) {
  assert.ok(rows.some(r=>r.name===name && r.speedKmh===speed && r.speedSource==='street'));
}
assert.equal(streetRules({name:'VERDI'}).speedKmh,45);
assert.equal(streetRules({name:'RBLA REPUBLICA DE CHILE',speed_kmh:45}).speedKmh,45);
for (const [direction,a,b] of [['both',true,true],['forward',true,false],['reverse',false,true],[undefined,null,null]]) {
  const rules=streetRules({direction,two_way:false});
  assert.equal(allowsTravel(rules,true),a);
  assert.equal(allowsTravel(rules,false),b);
}
console.log(rows.filter(r=>r.name).length,'named segments of',network.length);
