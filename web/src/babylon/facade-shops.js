import * as T from 'three';
import {displayBays} from '../rivera-lab/display.js';
import {cellUV} from './facade-atlas.js';

// Identify the surveyed openings themselves. Shop locations stay tied to
// solano.js even if a later export changes their order or building IDs.
export function shopType({position:[x,,z],width,height,tint,display}){
  const s=-(x+33.72234)*.59271852+(-z-116.12997)*.80540968;
  const t=(x+33.72234)*.80540968+(-z-116.12997)*.59271852;
  if(Math.abs(s-94)<.2){
    if(Math.abs(t+27.2)<.18&&tint===0xfff6ea)return 'grido';
    if(Math.abs(t+23.95)<.18&&tint===0xfff4e2)return 'express';
  }
  if(s>122&&s<145&&t< -10&&t> -35&&tint===0xf6f8ff&&Math.abs(height-2.90)<.02)return 'pharmacy';
  if(!display&&tint===0xfff4e2&&width<1.5&&s>84&&s<95&&t> -23&&t< -10)return 'frost';
  return null;
}

const rubber=new T.Color(0x1f2021);
const alloy=new T.Color(0xa9abad);
const white=new T.Color(0xffffff);

export function shopRecesses(face,details){
  const openings=details.find(m=>m.userData.shopOpenings)?.userData.shopOpenings;
  if(!openings)return 0;
  const displays=displayBays(openings);
  let count=0,grocery=0;
  for(const [i,o] of openings.entries()){
    const type=displays[i]?'grocery':shopType(o);
    if(!type)continue;
    const {position:[x,z,minusY],angle,width,height}=o;
    const dx=Math.cos(angle),dy=Math.sin(angle);
    const w=width-.02,h=height-.02;
    const point=(u,v,d,uv=[u,v])=>[x+dx*(u-w/2)+dy*d,-minusY+dy*(u-w/2)-dx*d,z+v-h/2,...uv];
    function rect(kind,color,l,r,b,t,d,cell){
      const at=(a,v)=>point(l+(r-l)*a,b+(t-b)*v,d,cell===undefined?[a,v]:cellUV(cell,a,v));
      face(kind,color,at(0,0),at(1,0),at(1,1),at(0,1));
    }
    // Draw the backdrop just ahead of the original room proxy but behind
    // the measured signs, shelf rails, mullions and transparent outer pane.
    const parts=type==='pharmacy'?Math.max(2,Math.round((w+.14)/1.4)):1;
    for(let k=0;k<parts;k++){
      let cell;
      if(type==='grocery')cell=grocery++%3;
      if(type==='grido')cell=4;
      if(type==='express')cell=3;
      if(type==='frost')cell=5;
      if(type==='pharmacy')cell=k%4===0?7:k%4===1?3:6;
      rect('shop-recess',white,w*k/parts,w*(k+1)/parts,0,h,.008,cell);
    }
    if(type==='pharmacy'||type==='express'||type==='grido'){
      const leaves=type==='pharmacy'?parts:type==='express'?2:3;
      for(let j=1;j<leaves;j++){
        const u=j*w/leaves;
        rect('trim',rubber,u-.024,u+.024,0,h,.071);
        rect('trim',alloy,u-.024,u-.018,0,h,.073);
      }
      const y=type==='pharmacy'?h*.78:h-.22;
      rect('trim',rubber,0,w,y,y+.043,.072);
      rect('trim',alloy,0,w,.025,.06,.074);
    }
    count++;
  }
  return count;
}
