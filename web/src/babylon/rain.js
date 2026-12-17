import {MirrorTexture,Plane,Texture,Vector3} from '@babylonjs/core';
import {rainField} from './rain-field.js';

export function rainfall(scene,roads,center,down,texture,pilot){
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
  mirror.level=pilot ? .84:.92;
  if(pilot){
    pilot.mirror=mirror;
    mirror.mirrorPlane=pilot.rig.floor;
  }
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
