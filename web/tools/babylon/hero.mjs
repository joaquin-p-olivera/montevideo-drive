// Original Montevideo Drive body kit, built on the project's full-size sedan
// loft. Rebuild from web/ with node tools/babylon/hero.mjs. Y up, +X forward.
import * as T from 'three';
import {writeFile} from 'node:fs/promises';
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js';
import {shell} from '../coachwork/shell.mjs';
import {Workshop,vec,steps,mix,sin,cos,PI,dark,seal,chrome,satin} from '../coachwork/mesh.mjs';
import {CAR_TYPES} from '../../src/carmodels.js';

const shop=new Workshop(true), car=CAR_TYPES.sedan;
const face=shell(shop,'sedan',car);
const white=0xffffff,carbon=0x24282e;
const ribbon=(sign,key,color,side,start,end,low,high,lift,sweep=0,lean=0)=>{
  shop.patch(key,color,24,3,[sign,0,0],(u,v)=>{
    const f=mix(start,end,u)*(1+lean*(v-.5));
    return face(sign,side*f,mix(low,high,v)+sweep*f*f,lift);
  });
};

// Deep central intake, horizontal fins and a perimeter extending below the plate.
// Leave the existing plate surface free in the centre of both bumpers.
for(const s of [-1,1]){
  const nose=s>0;
  ribbon(s,'trim',carbon,1,-1,1,.002,.135,.014,.001);
  for(const side of [-1,1]){
    const strip=(...args)=>ribbon(s,...args.slice(0,2),side,...args.slice(2));
    if(nose){
      strip('trim',satin,0,.537,.102,.571,.018,.008,-.18);
      strip('trim',seal,0,.514,.120,.553,.021,.008,-.17);
      for(let i=0;i<5;i++){
        const y=.164+.067*i;
        strip('trim',0x3c454f,0,.538-i*.015,y,y+.015,.026,.009);
      }
      strip('trim',dark,0,.448,.612,.739,.021,0,.13);
      strip('chrome',chrome,0,.449,.683,.699,.024);
      strip('trim',seal,.612,.889,.144,.486,.018,.049,.064);
      strip('chrome',satin,.679,.835,.242,.26,.022,.051);
      strip('front',0xd8ecff,.698,.821,.272,.299,.028,.058);
    }else{
      strip('trim',seal,0,.907,.024,.182,.022,.032,-.04);
      strip('trim',dark,0,.506,.298,.56,.014,.002,.10);
      strip('trim',seal,0,.416,.652,.716,.021,.009);
      strip('chrome',chrome,0,.415,.663,.685,.025,.009);
      strip('rear',0xcb1317,.72,.895,.236,.269,.023,.036);
      if(side===1){
        const crest=face(-1,0,.764,.016);
        shop.oval('chrome',chrome,crest,.019,.045,.058,0,20);
        shop.oval('trim',dark,crest.add(vec(-.007,0,0)),.017,.034,.043,0,20);
      }
      // Elliptical polished exhaust sleeves with recessed inner walls.
      for(const k of [.635,.786]){
        const p=face(-1,k*side,.099,.038);
        for(const [r,color,lift] of [[1,chrome],[.83,seal]]){
          shop.add('chrome',new T.CylinderGeometry(r,r,.083,32,1)
            .rotateZ(PI/2).scale(1,.042,.052).translate(p.x-(r===1?0:.002),p.y,p.z),color);
        }
      }
      for(const f of [.15,.315,.47]){
        const p=face(-1,side*f,.053,.012);
        shop.add('trim',new T.BoxGeometry(.15,.098,.014).rotateZ(.18)
          .translate(p.x+.05,p.y-.033,p.z),dark);
      }
    }
    // The running light connects to the return moulded into the fender.
    const lens=(key,color,left,right,y0,y1,lift)=>{
      shop.patch(key,color,22,3,[s,0,0],(u,v)=>{
        const t=mix(left,right,u);
        // Map each LED into its own sub-band. At the quarter panel match
        // the sweep, height, thickness and offset of the original side lens.
        const band=mix(y0,y1,v);
        const rise=(nose?.66:.70)+(nose?.084:.108)*t-.022*sin(t*PI);
        const depth=(.75+.36*sin(t*PI))*.84*(nose?.202:.229);
        return face(s,side*mix(nose?.396:.376,1,t),rise+(band-.52)*depth,lift);
      });
    };
    lens('trim',seal,0,1,0,1,.016);
    lens('trim',nose?0x253044:0x550918,.017,.983,.065,.924,.022);
    const key=nose?'front':'rear';
    lens(key,nose?white:0xff271a,.033,1,.65,.79,.031);
    lens(key,nose?0xb8dcff:0xea1418,.045,.089,.19,.734,.038);
    if(nose){
      for(let i=0;i<3;i++){
        const t=.228+i*.201;
        const p=face(1,side*mix(.396,1,t),.631+.064*t-.013*sin(t*PI),.034);
        shop.oval('chrome',chrome,p,.015,.027,.046);
        shop.oval('front',0xafcdff,p.add(vec(.005,0,0)),.014,.019,.032);
      }
      lens('trim',0xe69848,.853,.945,.277,.614,.039);
    }else{
      lens('trim',0xe4d4b3,.805,.945,.234,.53,.033);
      lens('chrome',chrome,.05,.92,.82,.861,.031);
      for(let i=0;i<5;i++)lens('rear',0xea1e24,.146+i*.126,.221+i*.126,.17,.408,.035);
    }
    const plate=face(s,0,nose?.438:.453,nose?.035:.021);
    if(side===1)shop.add('trim',new T.BoxGeometry(.017,.148,.536).translate(plate.x,plate.y,0),seal);
  }
  // A shaped blade on the trunk and a lower splitter around the nose.
  const blade=(u,v)=>{
    const f=(2*u-1)*(nose?.964:.935);
    const p=face(s,f,nose?.013:.975,.013);
    p.x+=s*(v*(nose?.118:.129)-.073)*(1-.53*f*f);
    p.y+=(nose?-.028:.009)+v*(nose?.014:.067)*(1-.68*f*f);
    return p;
  };
  for(const [side,key] of [[1,nose?'trim':'paint'],[-1,'trim']]){
    shop.patch(key,key==='paint'?white:carbon,44,5,[0,side,0],(u,v)=>{
      const p=blade(u,v);
      if(side<0)p.y-=.023;
      return p;
    });
  }
  shop.patch('trim',carbon,44,1,[s,0,0],(u,v)=>{
    const p=blade(u,1);p.y-=.023*v;return p;
  });
  for(const u of [0,1])shop.patch('trim',carbon,5,1,[0,0,u?1:-1],(v,h)=>{
    const p=blade(u,v);p.y-=.023*h;return p;
  });
}

// A panoramic panel follows the compound curvature of the original canopy.
// The backlight is laid farther back and the roof tapers into the rear glass.
shop.patch('roof',0x16202b,36,32,[0,1,0],(u,v)=>{
  const f=(2*v-1)*.883;
  return vec(mix(-.79,.27,u)+(2*u-1)*.062*(1-f*f),
    car.H-.194*(u-.55)**2-.052*f*f+.004,(car.W/2-.24)*f);
});
for(const s of [-1,1]){
  // Rolled end caps close the rocker against the two arch liners.
  for(const axle of [-1,1]){
    const lip=vec(axle*(car.wb/2-car.r-.054),car.r,s*.876);
    shop.tube('trim',carbon,.019,[lip,vec(axle*.934,.239,s*.844),vec(axle*.928,.182,s*.8)]);
  }
  shop.tube('trim',carbon,.019,steps(20).map(u=>vec(mix(-.95,.95,u),.184+.009*cos(2*PI*u),s*(.794+.031*sin(PI*u)))));
  shop.tube('chrome',satin,.004,steps(20).map(u=>vec(mix(-.95,.95,u),.196+.009*cos(2*PI*u),s*(.81+.031*sin(PI*u)))));
}
for(const [key,parts] of shop.parts){
  for(const g of parts){
    const p=g.attributes.position;
    for(let i=0;i<p.count;i++){
      const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
      const v=T.MathUtils.smoothstep(y,.965,1.47);
      p.setXYZ(i,x-(.096-.076*x)*v,y-(.071-.026*x)*v,z*(1-.033*v));
    }
    g.computeVertexNormals();
  }
}

// Forged ten spoke wheel, vented discs and tyre grooves in axle space.
// The machined lip and rubber stay concentric at all steering angles.
const r=car.r;
const profile=[[.761,-.075],[.866,-.104],[.959,-.092],[.996,-.067],
  [1,-.058],[1,-.047],[.986,-.045],[.986,-.042],[1,-.040],
  [1,-.005],[.986,-.003],[.986,.003],[1,.005],[1,.040],
  [.986,.042],[.986,.045],[1,.047],[1,.058],[.996,.067],
  [.96,.092],[.886,.101],[.824,.102],[.762,.088]];
const turn=(key,color,a,b)=>shop.patch(key,color,72,1,false,(u,v)=>{
  const distance=r*mix(a[0],b[0],v);
  return vec(distance*cos(2*PI*u),distance*sin(2*PI*u),mix(a[1],b[1],v));
});
for(let i=1;i<profile.length;i++)turn('tyre',0x1a1d20,profile[i-1],profile[i]);
turn('alloy',chrome,[.762,.088],[.731,.095]);
turn('alloy',0x434954,[.731,.095],[.731,.025]);
for(const [radius,z,c] of [[.76,.03,dark],[.598,.047,satin],[.298,.049,seal],[.20,.095,satin],[.10,.098,dark]])
  shop.add('alloy',new T.CircleGeometry(radius*r,64).translate(0,0,z),c);
for(let i=0;i<30;i++){
  const a=2*PI*i/30;
  shop.add('alloy',new T.CircleGeometry(.005,8).translate(.162*cos(a),.162*sin(a),.048),seal);
}
for(let i=0;i<10;i++){
  const a=2*PI*i/10;
  const spoke=(u,v,d)=>{
    const fraction=mix(.17,.751,u),theta=a+.165*u+(v-.5)*mix(.382,.084,u);
    return vec(r*fraction*cos(theta),r*fraction*sin(theta),.093-.014*sin(u*PI)-d);
  };
  shop.patch('alloy',chrome,9,1,[0,0,1],(u,v)=>spoke(u,v,0));
  for(const side of [0,1]){
    shop.patch('alloy',0x505966,9,1,!!side,(u,v)=>spoke(u,side,.019*v));
  }
  if(i%2===0)shop.add('alloy',new T.CylinderGeometry(.008,.008,.007,6)
    .rotateX(PI/2).translate(.046*cos(a),.046*sin(a),.098),chrome);
}

// Workshop supplies grouped primitives with normalized vertex colors.
const model=shop.finish();
for(const mesh of model.children){
  mesh.geometry.deleteAttribute('_doorjoints');
  if(mesh.name==='paint')mesh.material.color.set(0xb74513);
}
globalThis.FileReader??=class{
  async readAsArrayBuffer(blob){
    this.result=await blob.arrayBuffer();
    this.onloadend();
  }
};
const binary=await new GLTFExporter().parseAsync(model,{binary:true});
await writeFile('public/models/hero-sedan.glb',new Uint8Array(binary));
console.log('GT sedan',binary.byteLength,'bytes',model.children.map(m=>m.name));
