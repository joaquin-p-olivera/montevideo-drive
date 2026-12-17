import {MirrorTexture,Plane,Texture,Vector3} from '@babylonjs/core';

// Tileable low frequency depressions and broken edges. The mask describes
// surface water after rain, not surveyed drainage. G = roughness, B = F0 proxy.
export function rainField(size=512){
  let state=721;
  const noise=Float32Array.from({length:256**2},()=>((state=Math.imul(state,1664525)+1013904223>>>0)/4294967296));
  const fade=t=>t*t*(3-2*t);
  const mix=(a,b,t)=>a+(b-a)*t;
  function octave(u,v,n){
    const x=Math.floor(u*n),y=Math.floor(v*n);
    const get=(i,j)=>noise[(i%n)+256*(j%n)];
    const fx=fade(u*n-x),fy=fade(v*n-y);
    return mix(mix(get(x,y),get(x+1,y),fx),mix(get(x,y+1),get(x+1,y+1),fx),fy);
  }
  const out=new Uint8ClampedArray(size*size*4);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const u=x/size,v=y/size;
    const h=.44*octave(u,v,4)+.28*octave(u,v,8)+.15*octave(u,v,16)+
      .08*octave(u,v,32)+.04*octave(u,v,64)+.01*octave(u,v,128);
    const water=fade(Math.max(0,Math.min(1,(h-.46)/.094)));
    const i=(x+y*size)*4;
    out[i]=255;
    out[i+1]=Math.round(217-193*water);
    out[i+2]=Math.round(3+113*water);
    out[i+3]=255;
  }
  return out;
}

export function rainfall(scene,roads,center,down,texture){
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=512;
  canvas.getContext('2d').putImageData(new ImageData(rainField(),512,512),0,0);
  const mask=texture(canvas);
  mask.gammaSpace=false;
  mask.uScale=mask.vScale=.33;
  mask.wrapU=mask.wrapV=Texture.WRAP_ADDRESSMODE;
  // A single reduced-size planar pass supplements SSR when objects leave
  // the viewport. Fit a local plane at the sedan, not the entire city.
  const mirror=new MirrorTexture('Rivera',{width:640,height:360},scene,true);
  mirror.mirrorPlane=Plane.FromPositionAndNormal(Vector3.FromArray(center),Vector3.FromArray(down));
  mirror.level=.92;
  mirror.renderList=scene.meshes.filter(m=>!['road','road_concrete','ground','contact','mark'].includes(m.name));
  for(const {mat} of roads){
    mat.useRoughnessFromMetallicTextureAlpha=false;
    mat.useRoughnessFromMetallicTextureGreen=true;
    mat.useMetallnessFromMetallicTextureBlue=true;
  }
  return (wet,planar)=>{
    for(const {mat,s} of roads){
      mat.metallicTexture=wet?mask:null;
      mat.reflectionTexture=wet&&planar?mirror:null;
      mat.roughness=wet?1:.89;
      mat.metallic=wet?1:.01;
      mat.albedoColor.copyFromFloats(...s.tint).scaleInPlace(wet ? .79 : 1);
      mat.bumpTexture.level=wet ? .16 : .62;
    }
  };
}
