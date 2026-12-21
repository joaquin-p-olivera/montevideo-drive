import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {decodeCity} from '../../src/data.js';
import {partition} from './sectors.mjs';

test('sector ownership covers every original triangle exactly once, preserving the More access cut',async()=>{
  const source=async name=>readFile(new URL('../../public/assets/'+name,import.meta.url),'utf8');
  const {arrays}=decodeCity(JSON.parse(await source('city.json')),await source('city.b64.txt'));
  const {retained,sectors}=partition(arrays);
  assert.ok(retained.buildings.includes(864));
  assert.ok(sectors.size>1);
  let roofs=retained.indices.length,marks=0;
  for(const {bounds:[x,y,X,Y],roof,mark} of sectors.values()){
    for(const group of [roof,mark]){
      assert.equal(group.length%21,0);
      for(let i=0;i<group.length;i+=7){
        assert.ok(group[i]>=x&&group[i]<=X&&group[i+1]>=y&&group[i+1]<=Y);
      }
    }
    roofs+=roof.length/7;
    marks+=mark.length/7;
  }
  assert.equal(roofs,arrays.roof_idx.length);
  assert.equal(marks,arrays.mark_pos.length/3);
});
