import {Mesh,VertexData} from '@babylonjs/core';

const reach=[105,157,218,260,306];
const reflectionReach=[39,63,95,115,135];
const skipShadow=new Set(['ground','sea','sand','grass','road','road_concrete','mark','shop-glass']);
const skipReflection=new Set(['ground','sea','sand','grass','road','road_concrete','contact','mark','npc-contact']);

// City data is fetched once. Keep the CPU streams addressable, but create
// Babylon meshes (and thus GPU buffers) only within the residency envelope.
// Cell ownership is by first vertex, visibility by the actual bounds so a
// long roof / road triangle cannot disappear halfway across a cell edge.
function describe({g,materials}){
  let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity;
  const p=g.positions;
  for(let i=0;i<p.length;i+=3){
    left=Math.min(left,p[i]); right=Math.max(right,p[i]);
    top=Math.min(top,p[i+2]); bottom=Math.max(bottom,p[i+2]);
  }
  const bytes=p.byteLength+g.normals.byteLength+g.indices.byteLength+
    g.uv.byteLength+g.colors.byteLength+(g.uv2?.byteLength??0);
  return {left,right,top,bottom,g,materials,bytes,mesh:null};
}

function upload(scene,{g,materials}){
  const mesh=new Mesh(g.kind,scene);
  const data=new VertexData();
  data.positions=g.positions;
  data.normals=g.normals;
  data.indices=g.indices;
  data.uvs=g.uv;
  if(g.uv2)data.uvs2=g.uv2;
  data.colors=g.colors;
  data.applyToMesh(mesh);
  mesh.material=materials.get(g.kind);
  mesh.receiveShadows=true;
  mesh.freezeWorldMatrix();
  return mesh;
}

export function streaming(scene,sources,shadow,mirror){
  const tiles=sources.map(describe);
  const dynamicReflection=scene.meshes.filter(m=>!skipReflection.has(m.name)
    &&!m.name.startsWith('npc-lamp')&&!m.name.startsWith('hub'));
  const shadowMap=shadow.getShadowMap();
  const dynamicCasters=shadowMap.renderList.slice();
  const sky=scene.getMeshByName('sky');
  let activeTiles=0,residentTiles=0,uploadedTiles=0,evictedTiles=0,residentBytes=0,residentTriangles=0;
  function select(center,level){
    const {x,z}=center;
    sky?.position.copyFrom(center);
    const range=reach[level],mirrorRange=reflectionReach[level];
    const reflect=dynamicReflection.slice(),casters=dynamicCasters.slice();
    activeTiles=0;
    for(const tile of tiles){
      const d2=Math.max(0,tile.left-x,x-tile.right)**2+Math.max(0,tile.top-z,z-tile.bottom)**2;
      const {g,bytes}=tile;
      // A short prefetch ring ahead of reveal, plus hysteresis so backing
      // up or turning near a threshold doesn't churn the same GPU buffers.
      if(!tile.mesh){
        if(d2>(range+22)**2)continue;
        tile.mesh=upload(scene,tile);
        uploadedTiles++;
        residentTiles++;
        residentBytes+=bytes;
        residentTriangles+=g.indices.length/3;
      }else if(d2>(range+48)**2){
        tile.mesh.dispose(false,false);
        tile.mesh=null;
        evictedTiles++;
        residentTiles--;
        residentBytes-=bytes;
        residentTriangles-=g.indices.length/3;
        continue;
      }
      const active=d2<=range**2;
      tile.mesh.setEnabled(active);
      if(!active)continue;
      activeTiles++;
      if(d2<52**2&&!skipShadow.has(g.kind))casters.push(tile.mesh);
      if(d2<mirrorRange**2&&!skipReflection.has(g.kind))reflect.push(tile.mesh);
    }
    shadowMap.renderList=casters;
    mirror.renderList=reflect;
  }
  return {select,stats:()=>({tiles:tiles.length,activeTiles,residentTiles,uploadedTiles,
    evictedTiles,residentBytes,residentTriangles})};
}
