import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {Texture} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {decodeCity} from '../../src/data.js';
import {panelStreams} from '../../src/babylon/mapped-fronts.js';
import {panelTextures} from '../../src/babylon/facade-pbr.js';

const file=name=>readFileSync(new URL('../../public/assets/'+name,import.meta.url));
const city=decodeCity(JSON.parse(file('city.json')),file('city.b64.txt').toString());
const props=JSON.parse(file('props.json'));

test('Babylon uses one LOD of every registered GLB panel and rejects stale cuts before batching',async()=>{
  const loader=new GLTFLoader();
  // Exercise the actual glTF primitive and association decoder. Only image
  // decoding needs a browser and is covered by the Chromium workflow.
  loader.register(()=>({name:'NodeImages',loadTexture:i=>Promise.resolve(new Texture({index:i}))}));
  const bytes=gunzipSync(file('panels.bin'));
  const model=await loader.parseAsync(Uint8Array.from(bytes).buffer,'');
  const panels=model.parser.json.extras.panels;
  const {streams,walls,doors,count}=panelStreams(model,city,props.bdetails);
  assert.equal(count,panels.length);
  assert.ok(count>70);
  assert.equal(walls.size,panels.flatMap(p=>p.triangles).length);
  assert.equal(doors.size,panels.filter(p=>p.door!==null).length);
  for(const door of doors)assert.ok(props.bdetails.doors.includes(door));
  const baked=streams.filter(([kind])=>kind.startsWith('panel-'));
  assert.equal(baked.length,6);
  assert.equal(baked.reduce((n,[,g])=>n+g.index.count/3,0),
    panels.flatMap(p=>p.near).reduce((n,r)=>n+r.count,0));
  for(const [,,m,tint,img] of baked)assert.ok(panelTextures.has(img));
  for(const [,geometry] of streams)for(const attr of Object.values(geometry.attributes))
    assert.ok(attr.array.every(Number.isFinite));
  const first=panels[0];
  first.near[0].firstTriangle=-1;
  assert.throws(()=>panelStreams(model,city,props.bdetails),/Invalid panel range/);
  first.building=1008;
  assert.throws(()=>panelStreams(model,city,props.bdetails),/Stale facade anchor/);
});
