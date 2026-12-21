import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {BufferAttribute,BufferGeometry,PlaneGeometry,Texture,TextureLoader} from 'three';
import {decodeCity,Ground} from '../../src/data.js';
import {beachAccess} from '../../src/beach.js';
import {promenade} from '../../src/babylon/promenade.js';
import {coastalTerrain} from '../../src/babylon/terrain.js';

const asset=name=>readFileSync(new URL('../../public/assets/'+name,import.meta.url),'utf8');
const city=decodeCity(JSON.parse(asset('city.json')),asset('city.b64.txt'));
const {rambla}=JSON.parse(asset('props.json'));

test('IM sidewalk, promenade and path retain every face and the original physical scale',t=>{
  t.mock.method(TextureLoader.prototype,'load',()=>new Texture());
  const ground=new Ground(city),a=city.arrays,start=a.sidewalk_pos.length/3;
  beachAccess(city,ground);
  const g=new BufferGeometry();
  g.setAttribute('position',new BufferAttribute(a.sidewalk_pos.slice(),3));
  g.setIndex(new BufferAttribute(a.sidewalk_idx,1));
  g.rotateX(-Math.PI/2).computeVertexNormals();
  const before=g.index.array.slice();
  const layers=new Map(promenade(g,rambla,[start,g.attributes.position.count]));
  assert.deepEqual(g.index.array,before);
  const walk=layers.get('promenade'),path=layers.get('beach-path');
  assert.equal(path.attributes.position.count,108);
  assert.ok(walk.attributes.position.count>100);
  assert.equal(layers.get('sidewalk').index.count+walk.attributes.position.count+108,before.length);
  for(const mesh of [walk,path]){
    const {position:p,uv}=mesh.attributes;
    for(let k=0;k<p.count;k+=3){
      const length=Math.hypot(p.getX(k)-p.getX(k+1),p.getZ(k)-p.getZ(k+1));
      const period=Math.hypot(uv.getX(k)-uv.getX(k+1),uv.getY(k)-uv.getY(k+1));
      assert.ok(Math.abs(length-2.4*period)<.0001);
    }
  }
});

test('the overlap at the IM edge stays grassy under the wall and fades to bare sand',()=>{
  const {nx,ny,cell}=city.grid,ground=new Ground(city);
  const plane=new PlaneGeometry((nx-1)*cell,(ny-1)*cell,nx-1,ny-1).rotateX(-Math.PI/2);
  const p=plane.attributes.position;
  for(let i=0;i<p.count;i++)p.setY(i,ground.height[i]);
  const flags=ground.flags.slice();
  let edge=0,mixed=0,sand=0;
  coastalTerrain(plane,ground,(kind,g)=>{
    if(kind!=='sand')return;
    const {color}=g.attributes;
    for(const k of g.index.array){
      const x=p.getX(k),y=-p.getZ(k),w=color.getX(k);
      assert.ok(w>=0&&w<=1);
      if(x<60||x>140)continue;
      if((flags[k]&13)&&w===1)edge++;
      if(w>0&&w<1)mixed++;
      if(y< -100&&w===0)sand++;
    }
  },rambla.edge);
  assert.deepEqual(ground.flags,flags);
  assert.ok(edge>0&&mixed>0&&sand>0,JSON.stringify({edge,mixed,sand}));
});
