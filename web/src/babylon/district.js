import {retail,shopLayers,towerBands} from './fronts.js';
import {sedan} from './sedan.js';
// CPU adapter for the current survey. No renderer is created here. Both
// backends receive the same right-handed, metre-based triangle streams.
import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {decodeCity,Ground} from '../data.js';
import {buildPalms} from '../palms.js';
import {gradeVerge,solanoDetails,riveraPalms,verdiWalls} from '../solano.js';
import {solanoWalk} from '../solano-walk.js';
import {flattenSetbacks} from '../ground-repair.js';
import {roadSampler,wheelPose} from '../wheel-contact.js';
import {unpackCar} from '../coachwork.js';
import {buildCables,buildFurniture} from '../furniture.js';
import {TrafficLights} from '../traffic.js';
import {buildLamps,buildTrees,pruneTrees} from '../props.js';
import {clouds} from './clouds.js';
import {faceUp,buildBalconies} from '../world.js';
import {preparePlates} from '../car-finishes.js';
import {displayAtlas,displayBays} from '../rivera-lab/display.js';
import {treeTextures} from '../tree-textures.js';

const inside=(x,z,r)=> (x+108)**2+(z+191)**2<r*r;
const origin=[-116,15,-188];
export function roadPoint(u,v,h) {
  // Along and across Rivera. Positive v points to the shop side.
  return [u*Math.cos(.559)+v*Math.sin(.559),h,-u*Math.sin(.559)+v*Math.cos(.559)];
}
const id=new T.Matrix4(), white=new T.Color(0xffffff);
const p=new T.Vector3(),n=new T.Vector3(),c=new T.Color(),rotation=new T.Matrix3();
function batcher(){
  const groups=new Map();
  function add(kind,g,m=id,tint=white,map=null,r=0,tile=0) {
    if(!groups.has(kind)) groups.set(kind,{kind,map,positions:[],normals:[],colors:[],uv:[],indices:[]});
    const b=groups.get(kind);
    const {position,normal,color,uv}=g.attributes;
    const index=g.index?.array;
    const count=index?.length??position.count;
    const ids=new Map();
    rotation.getNormalMatrix(m);
    for(let j=0;j<count;j+=3){
      const first=index?index[j]:j;
      if(r && !inside(position.getX(first),position.getZ(first),r)) continue;
      for(let k=0;k<3;k++){
        const i=index?index[j+k]:j+k;
        let out=ids.get(i);
        if(out===undefined){
          out=b.positions.length/3;
          ids.set(i,out);
          p.fromBufferAttribute(position,i).applyMatrix4(m);
          n.fromBufferAttribute(normal,i).applyMatrix3(rotation).normalize();
          c.copy(tint);
          if(color){c.r*=color.getX(i);c.g*=color.getY(i);c.b*=color.getZ(i);}
          b.positions.push(p.x-origin[0],p.y-origin[1],p.z-origin[2]);
          b.normals.push(n.x,n.y,n.z);
          b.colors.push(c.r,c.g,c.b,1);
          if(tile){
            const top=Math.abs(n.y)>.6;
            b.uv.push((top||Math.abs(n.z)>.6?p.x:p.z)/tile,(top?-p.z:p.y)/tile);
          }else b.uv.push(uv?.getX(i)??0,uv?.getY(i)??0);
        }
        b.indices.push(out);
      }
    }
  }
  function finish(){
    return [...groups.values()].filter(b=>b.indices.length).map(b=>{
      for(const key of ['positions','normals','uv','colors']) b[key]=Float32Array.from(b[key]);
      b.indices=Uint32Array.from(b.indices);
      return b;
    });
  }
  return {add,finish};
}

function cityLayers(city,ground,add,enhanced) {
  const a=city.arrays;
  for(const kind of ['wall','roof','sidewalk','curb','road','road_concrete','mark']){
    const g=new T.BufferGeometry();
    const src=kind==='road_concrete'?'road':kind;
    const pos=new T.BufferAttribute(a[src+'_pos'].slice(),3);
    g.setAttribute('position',pos);
    const index=a[kind+'_idx'];
    if(index)g.setIndex(new T.BufferAttribute(['curb','wall','roof'].includes(kind)?index:faceUp(pos.array,index),1));
    if(kind==='wall'||kind==='mark'){
      const color=new T.Float32BufferAttribute(new Float32Array(pos.count*3),3);
      g.setAttribute('color',color);
      for(let i=0;i<pos.count;i++){
        if(kind==='mark'){
          if(a.mark_col[i]) color.setXYZ(i,.88,.62,.12);
          else color.setXYZ(i,.86,.86,.84);
          pos.setZ(i,pos.getZ(i)+.008);
        }else{
          const b=city.buildings[a.wall_bld[i]];
          color.setXYZ(i,b[6]??.75,b[7]??.7,b[8]??.64);
          if(pos.getZ(i)<b[0]+.05) pos.setZ(i,b[0]-1.5);
        }
      }
    }
    g.rotateX(-Math.PI/2).computeVertexNormals();
    if(enhanced&&kind==='wall'){
      // Match the facade material table used by the game. Preserve the
      // original per-building tint and never infer windows on party walls.
      const byFinish=new Map();
      const uv=new T.BufferAttribute(new Float32Array(pos.count*2),2);
      g.setAttribute('uv',uv);
      for(let i=0;i<pos.count;i+=3){
        const b=city.buildings[a.wall_bld[i]];
        const finish=b[4]===3?'tower':['plaster','brick','wall','wall'][b[5]]||'wall';
        if(finish==='tower')for(let j=i;j<i+3;j++)
          uv.setXY(j,a.wall_u[j]/6,pos.getY(j)/(b[9]||3));
        if(!byFinish.has(finish))byFinish.set(finish,[]);
        byFinish.get(finish).push(i,i+1,i+2);
      }
      for(const [finish,index] of byFinish){
        const bands=finish==='tower';
        add(finish,g.setIndex(index),id,white,bands?towerBands():null,165,bands?0:finish==='brick'?2.7:3);
      }
      continue;
    }
    add(kind,g,id,white,null,kind==='wall'||kind==='roof'?165:104,kind==='sidewalk'?1.85:3);
  }
  const {nx,ny,cell,sink}=city.grid;
  const plane=new T.PlaneGeometry((nx-1)*cell,(ny-1)*cell,nx-1,ny-1).rotateX(-Math.PI/2);
  const pos=plane.attributes.position;
  for(let i=0;i<pos.count;i++) pos.setY(i,ground.height[i]-(ground.flags[i]&1?sink:0)-.015);
  plane.computeVertexNormals();
  add('ground',plane,id,white,null,120,1.85);
}

function survey(parts,add,enhanced){
  if(enhanced)retail(parts,add);
  let counter=0;
  const m=new T.Matrix4(),tint=new T.Color();
  for(const mesh of parts){
    if(!mesh.isMesh || mesh.userData.shadowOnly) continue;
    const g=mesh.geometry,mat=mesh.material;
    if(!g.attributes.normal)g.computeVertexNormals();
    const map=mat.map?.image;
    const label=mesh.name;
    if(enhanced&&(label==='Grido disc'||label==='Grido arm'))continue;
    if(mesh.userData.instanceLOD?.near===false) continue;
    const atlas=map instanceof HTMLCanvasElement;
    const tree=label==='tree-crowns'||(enhanced&&mat.alphaTest>0&&!!map);
    if(label==='Solano shop glazing'){
      if(enhanced)shopLayers(mesh.userData.shopOpenings,add);
      const windows=displayBays(mesh.userData.shopOpenings);
      const indices=[[],[]];
      for(const i of g.index.array)indices[+windows[i>>2]].push(i);
      const pane=g.clone();
      add('store',pane.setIndex(indices[0]),mesh.matrix,mat.color,null,85);
      add('display',pane.setIndex(indices[1]),mesh.matrix,white,displayAtlas().image,85);
      continue;
    }
    const category=atlas?'atlas'+counter++:
      label==='Farmashop columns'?'columns':g.attributes.exposedGlass?'window':
      mat.transparent && mat.opacity<.6?'window':mat.metalness>.25?'metal':'paint';
    if(!mesh.isInstancedMesh){
      add(category,g,mesh.matrix,mat.color||white,atlas?map:null,85);
      continue;
    }
    for(let i=0;i<mesh.count;i++){
      mesh.getMatrixAt(i,m);
      const [x,,z]=m.elements.slice(12,15);
      if(!inside(x,z,64))continue;
      tint.copy(mat.color||white);
      if(mesh.instanceColor) mesh.getColorAt(i,tint);
      const finish=g.attributes.finishData?.getX(i);
      const kind=tree?'leaves'+counter:label==='tree-trunks'?'bark':finish===1?'plaster':finish===2?'brick':finish===4?'metal':category;
      const scale=kind==='brick'?2.7:kind==='plaster'?1.8:0;
      add(kind,g,m,tint,tree||atlas||kind==='bark'?map:null,0,scale);
    }
    if(tree)counter++;
  }
}
// Equivalent to the fleet's tyre and underbody contact mask. Bake once
// onto the same metric quad, so neither backend needs a custom shader.
function contactMask({contact,axles}){
  const canvas=document.createElement('canvas');
  canvas.width=256;
  canvas.height=128;
  const ctx=canvas.getContext('2d'),image=ctx.createImageData(256,128);
  const {width,height}=contact.parameters;
  const fade=d=>1-T.MathUtils.smoothstep(d,0,1);
  for(let y=0;y<128;y++)for(let x=0;x<256;x++){
    const u=Math.abs((x+.5)/128-1),v=Math.abs((y+.5)/64-1);
    const dx=(u*width/2-axles[0])/.35,dz=(v*height/2-axles[1])/.24;
    const body=.68*fade((u-.5)*2)*fade((v-.52)/.48);
    image.data[4*(256*y+x)+3]=255*(body+(.95-body)*fade(dx*dx+dz*dz));
  }
  ctx.putImageData(image,0,0);
  return canvas;
}

async function car(add,ground,enhanced){
  const gltf=await new GLTFLoader().loadAsync('./models/buceo/sedan-player.glb');
  const model=unpackCar(gltf.scene,'sedan',false);
  const [dx,,dz]=roadPoint(2,1.65,0);
  const x=origin[0]+dx,y=-origin[2]-dz;
  const {pitch,roll,z}=wheelPose(ground,x,y,.559,model.axles);
  const m=new T.Matrix4().makeRotationFromEuler(new T.Euler(roll,.559,pitch,'YZX')).setPosition(x,z,-y);
  for(const key of ['paint','body','front','rear','glass'])add('car-'+key,model[key],m);
  add('contact',model.contact,m,white,contactMask(model));
  if(enhanced)sedan(model,add,m);
  const atlas={};
  preparePlates(atlas);
  const uv=model.plate.attributes.uv;
  for(let i=0;i<uv.count;i++)uv.setXY(i,(.018+.964*uv.getX(i))/8,(15.018+.964*uv.getY(i))/16);
  add('car-plate',model.plate,m,white,atlas.map.image);
  return {center:[dx,z-origin[1],dz],down:new T.Vector3(0,-1,0).transformDirection(m).toArray()};
}

export async function district(enhanced=false){
  const read=async (name,json=true)=>{
    const response=await fetch('./assets/'+name);
    if(!response.ok) throw Error(name);
    return json?response.json():response.text();
  };
  const [manifest,raw,props,tree]=await Promise.all([read('city.json'),read('city.b64.txt',false),read('props.json'),treeTextures()]);
  const city=decodeCity(manifest,raw),ground=new Ground(city);
  ground.roadAt=roadSampler(city.arrays);
  const details=solanoDetails(city,ground);
  flattenSetbacks(city,ground);
  gradeVerge(details,ground);
  const {add,finish}=batcher();
  cityLayers(solanoWalk(city,ground),ground,add,enhanced);
  const signals=new TrafficLights(props.lights,city.arrays,ground);
  signals.update(0);
  const trees=buildTrees(pruneTrees(props.trees,signals.items),props.species,{...tree,terminal:true},'summer');
  const context=enhanced?[
    ...buildBalconies(city,verdiWalls(details)).children.filter(m=>m.isInstancedMesh),
    ...buildPalms(riveraPalms(details,ground,props.palms))
  ]:[];
  survey([...details,...signals.meshes,...buildLamps(props.lamps,ground).meshes,...buildFurniture(props.furniture),...trees,...context],add,enhanced);
  const links=buildCables(props.cables).geometry.attributes.position;
  const rod=new T.CylinderGeometry(.017,.017,1,5);
  const u=new T.Vector3(0,1,0);
  for(let i=0;i<links.count;i+=2){
    if(!inside(links.getX(i),links.getZ(i),58))continue;
    const a=new T.Vector3().fromBufferAttribute(links,i), b=new T.Vector3().fromBufferAttribute(links,i+1);
    const len=a.distanceTo(b);
    const q=new T.Quaternion().setFromUnitVectors(u,b.clone().sub(a).normalize());
    add('wire',rod,new T.Matrix4().compose(a.lerp(b,.5),q,new T.Vector3(1,len,1)));
  }
  const {center,down}=await car(add,ground,enhanced);
  const dome=new T.SphereGeometry(275,64,32);
  add('sky',dome,new T.Matrix4().makeTranslation(...origin),white,clouds());
  return {groups:finish(),center,down};
}
