import {RawTexture, Texture} from '@babylonjs/core';
import {streetIrradiance} from '../street-irradiance.js';
import {lampHeads} from '../props.js';
import {lampProfile,lampLevel} from '../lamplight.js';
import {sun} from './look.js';

const receivers=new Set(['road','road_concrete','sidewalk','promenade','beach-path','curb','mark','ground']);

// The heat maps are north-first and sampled in metres. Use UV2 so the
// orientation/scale of the PBR tiling in UV1 has no bearing on illumination.
export function groundCoords(group,ground){
  if(!receivers.has(group.kind))return;
  const p=group.positions,uv=group.uv2=new Float32Array(p.length/3*2);
  for(let i=0,j=0;i<p.length;i+=3){
    uv[j++]=.5+(p[i]-116)/ground.w;
    uv[j++]=.5+(p[i+2]-188)/ground.h;
  }
}

export function streetPools(heads,{nx,ny,w,h,cell}){
  const direct=new Float32Array(nx*ny),scattered=new Float32Array(nx*ny);
  for(const [x,y] of heads){
    const cx=(x+w/2)/cell-.5,cy=(h/2-y)/cell-.5,r=Math.ceil(42/cell);
    for(let j=Math.max(0,Math.ceil(cy-r));j<=Math.min(ny-1,cy+r);j++){
      for(let i=Math.max(0,Math.ceil(cx-r));i<=Math.min(nx-1,cx+r);i++){
        const [a,b]=lampProfile(cell*Math.hypot(i-cx,j-cy));
        const id=j*nx+i;
        direct[id]+=a;
        scattered[id]+=b;
      }
    }
  }
  const out=new Uint8Array(nx*ny*4);
  for(let i=0;i<nx*ny;i++){
    const t=Math.min(240,lampLevel(direct[i],scattered[i]));
    out.set([t,t*.776,t*.51,255],4*i);
  }
  return out;
}

export function indirect(scene,pilot,materials){
  const {ground,props,instances,city}=pilot;
  const {nx,ny}=ground;
  const bounce=streetIrradiance(ground,instances,city);
  bounce.update({x:sun[0],y:sun[1],z:sun[2]});
  const heads=lampHeads(props.lamps,ground);
  function map(bytes,name){
    const tex=RawTexture.CreateRGBATexture(bytes,nx,ny,scene,false,false,Texture.BILINEAR_SAMPLINGMODE);
    tex.name=name;
    tex.gammaSpace=false;
    tex.coordinatesIndex=1;
    tex.wrapU=tex.wrapV=Texture.CLAMP_ADDRESSMODE;
    return tex;
  }
  const day=map(bounce.map.image.data,'Street bounce');
  const night=map(streetPools(heads,ground),'Municipal luminaires');
  const surfaces=[...receivers].map(k=>materials.get(k)).filter(Boolean);
  function set(dark,enabled){
    const tex=dark?night:day;
    tex.level=dark?.10:enabled?.038:0;
    for(const mat of surfaces)mat.lightmapTexture=tex;
  }
  return {set,heads};
}
