import {Mesh,VertexData,PBRMaterial,Color3} from '@babylonjs/core';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';

// Use the same loader as the rest of the fleet, then move only the model's
// buffers into Babylon. No extra scene, render loop or animation skeleton.
const finishes={
  paint:  [0xc64819,.58,.245,.095],
  roof:   [0xb3c8de,.51,.115,.066],
  glass:  [0x486170,.42,.106,.085],
  chrome: [0xffffff,.79,.215],
  alloy:  [0xffffff,.69,.255],
  trim:   [0xffffff,.24,.46],
  body:   [0xffffff,.24,.415],
  tyre:   [0xf2f3f4,.02,.73],
  front:  [0xffffff,.24,.16,.08],
  rear:   [0xffffff,.24,.16,.078],
};

function finish(scene,key){
  const [color,metallic,roughness,coat]=finishes[key];
  const mat=new PBRMaterial('GT '+key,scene);
  mat.albedoColor=Color3.FromInts(color>>16,color>>8&255,color&255).toLinearSpace();
  mat.metallic=metallic;
  mat.roughness=roughness;
  // Trim and spokes are open surfaces with hard edges.
  mat.backFaceCulling=key==='glass';
  if(coat){
    mat.clearCoat.isEnabled=true;
    mat.clearCoat.intensity=.98;
    mat.clearCoat.roughness=coat;
  }
  if(key==='glass'){
    mat.alpha=.76;
    mat.needDepthPrePass=true;
  }
  return mat;
}

export async function installHero(scene,pilot,shadow){
  const gltf=await new GLTFLoader().loadAsync('./models/hero-sedan.glb');
  return assembleHero(gltf.scene,scene,pilot,shadow);
}

export function assembleHero(model,scene,pilot,shadow){
  const parent=scene.getTransformNodeByName('Player');
  const axles=parent.getChildren(n=>n.name==='Axle');
  if(axles.length!==4)throw Error('GT sedan requires four independent wheel transforms');
  // The plate UVs, underbody occlusion, seats and cut panel joints are shared
  // with v3. Remove obsolete casters before collecting the planar render list.
  const keep=new Set(['contact','cabin','seals','car-plate']);
  for(const mesh of parent.getChildMeshes()){
    // Maintain clearance between the rear-view mirror and the lower windscreen.
    if(mesh.name==='cabin')mesh.scaling.y=.96;
    if(keep.has(mesh.name)||mesh.isAnInstance)continue;
    shadow.removeShadowCaster(mesh);
    mesh.dispose();
  }
  let triangles=0;
  const lights={};
  model.traverse(({name,geometry})=>{
    if(!geometry)return;
    const {position,normal,color}=geometry.attributes;
    const mesh=new Mesh('GT '+name,scene);
    const data=new VertexData();
    data.positions=position.array;
    data.normals=normal.array;
    data.indices=geometry.index.array;
    const rgba=data.colors=new Float32Array(position.count*4);
    for(let i=0;i<position.count;i++){
      rgba[4*i]=color.getX(i);
      rgba[4*i+1]=color.getY(i);
      rgba[4*i+2]=color.getZ(i);
      rgba[4*i+3]=1;
    }
    data.applyToMesh(mesh);
    mesh.material=finish(scene,name);
    mesh.receiveShadows=true;
    if(name==='tyre'||name==='alloy'){
      axles.forEach((axle,i)=>{
        const part=i?mesh.createInstance(mesh.name+i):mesh;
        part.parent=axle;
      });
      triangles+=4*data.indices.length/3;
    }else{
      mesh.parent=parent;
      triangles+=data.indices.length/3;
    }
    if(name==='front'||name==='rear')lights[name]=mesh.material;
    if(name!=='glass')shadow.addShadowCaster(mesh);
  });
  function night(on){
    lights.front.emissiveColor.set(...(on?[1.34,1.55,1.8]:[.23,.255,.29]));
    lights.rear.emissiveColor.set(...(on?[1.48,.019,.004]:[.56,.006,.003]));
  }
  night(false);
  pilot.hero={night,triangles};
  return pilot.hero;
}
