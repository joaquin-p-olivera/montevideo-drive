import * as T from 'three';
import {CAR_TYPES} from '../carmodels.js';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';

// Cut the three signed joint fields in the GLB at zero. The resulting
// polylines follow the curved door skins and terminate at wheel openings.
export function panelGaps(geometry){
  const {position:p,normal:n,doorJoints:j}=geometry.attributes;
  const idx=geometry.index.array;
  const segments=[];
  for(let k=0;k<idx.length;k+=3){
    if(j.getX(idx[k])===10)continue;
    for(let channel=0;channel<3;channel++){
      const hits=[];
      for(let edge=0;edge<3;edge++){
        const a=idx[k+edge],b=idx[k+(edge+1)%3];
        const u=j.getComponent(a,channel),v=j.getComponent(b,channel);
        if((u<0)===(v<0))continue;
        const blend=attr=>new T.Vector3().fromBufferAttribute(attr,a)
          .lerp(new T.Vector3().fromBufferAttribute(attr,b),u/(u-v));
        hits.push(blend(p).addScaledVector(blend(n),.001));
      }
      if(hits.length===2&&hits[0].distanceToSquared(hits[1])>1e-10)segments.push(hits);
    }
  }
  return segments;
}

export function sedan(model,add,m,moving=false,shape='sedan'){
  const size=CAR_TYPES[shape];
  const van=shape==='van';
  // Match the seat line and dashboard to the belt and windshield of the
  // selected body. Never rescale the chassis, seams, wheel centres or plate.
  const put=(kind,g,color)=>{
    if(kind==='cabin'&&shape!=='sedan'){
      g.scale(size.L/4.45,1,size.W/1.74).translate(van?.34:0,size.belt-.93,0);
    }
    add(kind,g,m,new T.Color(color));
  };
  const pad=(x,y,z,w,h,d,r,color,tilt=0)=>put('cabin',
    new RoundedBoxGeometry(w,h,d,2,r).rotateZ(tilt).translate(x,y,z),color);
  const ring=(x,y,z,r,t,color,kind='alloy')=>put(kind,
    new T.TorusGeometry(r,t,6,64).translate(x,y,z),color);
  for(const [a,b] of panelGaps(model.paint)){
    put('seals',new T.TubeGeometry(new T.LineCurve3(a,b),1,.0034,5,false),0x18232a);
  }
  const [wheelbase,track]=model.axles,r=model.running.radius;
  for(const side of [-1,1]){
    // Contours behind the glass give real parallax, including the gap
    // between the headrests and the pillars.
    const z=side*.38;
    pad(.08,.777,z,.185,.65,.51,.072,0x302f2c,.18);
    pad(.01,1.16,z,.165,.218,.284,.068,0x454442,.12);
    if(!van)pad(-.87,1.08,z,.18,.18,.27,.057,0x383737,.12);
    pad(.19,.48,z,.52,.16,.49,.053,0x282b30);
    for(const x of [-wheelbase,wheelbase]){
      if(moving)continue; // Wheel details follow the hubs below.
      const oz=side*track;
      for(const [scale,depth] of [[.875,.1005],[.842,.102],[.781,.098]])
        ring(x,r,oz+side*depth,r*scale,.00185,0x292b2d,'rubber');
      ring(x,r,oz+side*.091,r*.682,.0048,0xc6cfd5);
      ring(x,r,oz+side*.101,r*.086,.0026,0xbac4cc);
      for(let i=0;i<5;i++){
        const a=i*2*Math.PI/5;
        put('alloy',new T.CylinderGeometry(.007,.007,.009,6).rotateX(Math.PI/2)
          .translate(x+Math.cos(a)*r*.137,r+Math.sin(a)*r*.137,oz+side*.103),0xb2b2b2);
      }
      put('caliper',new RoundedBoxGeometry(.059,.155,.046,2,.015)
        .translate(x-.14,r,oz+side*.05),0x8c3024);
    }
    pad(-.04,.64,side*.711,2.16,.46,.071,.03,0x1f2324);
  }
  if(moving){
    ring(0,0,.091,r*.682,.0048,0xc6cfd5,'hub');
    for(let i=0;i<5;i++){
      const a=i*2*Math.PI/5;
      put('hub',new T.CylinderGeometry(.007,.007,.009,6).rotateX(Math.PI/2)
        .translate(Math.cos(a)*r*.137,Math.sin(a)*r*.137,.103),0xb2b2b2);
    }
  }
  if(van)pad(-.43,1.05,0,.05,1.14,1.48,.018,0x434747);
  else pad(-.92,.714,0,.205,.64,1.35,.09,0x292629,.22);
  pad(.866,.797,0,.43,.16,1.342,.065,0x1b1d22);
  if(!van)pad(-1.32,.912,0,.8,.071,1.422,.023,0x222324);
  put('cabin',new T.TorusGeometry(.163,.019,8,32).rotateY(Math.PI/2).rotateZ(-.43)
    .translate(.503,.902,-.382),0x18191a);
  pad(.507,.9,-.382,.084,.114,.18,.038,0x262725);
  pad(shape==='sedan'?.543:.48,shape==='hatch'?1.23:1.276,0,.05,.065,.213,.02,0x1c2025);
}

export function carFinish(mat,kind){
  switch(kind){
    case 'car-paint':
      mat.albedoColor.set(.19,.34,.47);
      mat.roughness=.26;
      mat.metallic=.69;
      mat.clearCoat.intensity=.85;
      mat.clearCoat.roughness=.095;
      break;
    case 'car-glass':
      mat.albedoColor.set(.041,.082,.103);
      mat.metallic=.28;
      mat.roughness=.095;
      mat.alpha=.68;
      mat.backFaceCulling=true;
      mat.needDepthPrePass=true;
      break;
    case 'car-front':
    case 'car-rear':
      mat.clearCoat.isEnabled=true;
      mat.clearCoat.roughness=.11;
      mat.emissiveColor.set(.115,.104,.095);
      if(kind==='car-rear')mat.emissiveColor.set(.15,.004,.002);
      break;
    case 'alloy':
      mat.roughness=.22;
      mat.metallic=.82;
      break;
  }
}
