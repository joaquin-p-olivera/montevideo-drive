import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RollingWheels } from './rolling-wheels.js';
import { carMaterials } from './cars.js';

// Original low-floor bus. Local +X forward, +Z kerb side, length ~12 m.
// Both LODs use the same stations, axle centres and destination panel.
const navy=0x143659, blue=0x166193, cyan=0x42bbcb, ivory=0xe2e4dc;
const trim=0x1a222a, seal=0x0e1318, alloy=0xa4acaf, amber=0xff992d;
const sideEnd=5.5, half=1.245, axle=3, track=1.09, tyre=.48;
const lerp=THREE.MathUtils.lerp;

// A raked front, shallower rear and rolled gutter. The windscreen, sign,
// headlamps and wipers all follow the same bowed surface as the shell.
const width=y=>half-.033*Math.max(0,y-1.16)-.081*Math.max(0,(y-2.78)/.26)**2;
function face(end,z,y,d=0) {
  const front=end>0;
  const bow=(front?.087:.04)*(z/.95)**2;
  const rake=(front?.106:.037)*Math.max(0,y-1.06);
  const tuck=.067*Math.max(0,(.55-y)/.24)+.073*Math.max(0,(y-2.87)/.17)**2;
  return [end*((front?5.96:5.91)-bow-rake-tuck+d),y,z];
}

// Keep only wheel state alive once the temporary authoring buffers
// have been combined and uploaded.
function bindWheels(wheels){
  return distance=>{
    wheels.place(0,distance,0);
    wheels.commit(1);
  };
}

export function busModel(near) {
  const sections={body:[],glass:[],front:[],rear:[]};
  const steps=(n,a=0,b=1)=>Array.from({length:n+1},(_,i)=>lerp(a,b,i/n));

  // Merge by finish, including the small fittings. Glass vertex values
  // encode a darker upper band for the fleet's shared reflection shader.
  function shade(key,y) {
    return key==='glass' ? THREE.MathUtils.clamp(1.25-y*.304,.43,.94) : 1;
  }
  function add(g,tint,key='body'){
    const color=new THREE.Color(tint);
    const p=g.attributes.position;
    const c=new THREE.Float32BufferAttribute(new Float32Array(p.count*3),3);
    for(let i=0;i<p.count;i++){
      const f=shade(key,p.getY(i));
      c.setXYZ(i,color.r*f,color.g*f,color.b*f);
    }
    g.setAttribute('color',c);
    g.deleteAttribute('uv');
    sections[key].push(g.index?g.toNonIndexed():g);
  }
  function box(x,y,z,w,h,d,tint,r=0,key='body'){
    const g=near && r ? new RoundedBoxGeometry(w,h,d,1,r) : new THREE.BoxGeometry(w,h,d);
    add(g.translate(x,y,z),tint,key);
  }
  // Collect the grids by finish. Compute normals once per batch but
  // keep distinct samples across hard edges and colour boundaries.
  const grids={};
  const ink=new THREE.Color();
  function patch(us,vs,point,reverse,tint,key='body'){
    const {points,indices,colors}=grids[key]??={points:[],indices:[],colors:[]};
    const start=points.length/3,n=us.length;
    ink.set(tint);
    for(const v of vs) for(const u of us) {
      const p=point(u,v);
      points.push(...p);
      const f=shade(key,p[1]);
      colors.push(ink.r*f,ink.g*f,ink.b*f);
    }
    for(let j=0;j<vs.length-1;j++) for(let i=0;i<n-1;i++){
      const a=start+j*n+i,b=a+1,c=a+n,d=c+1;
      if(reverse) indices.push(a,c,b,b,c,d);
      else indices.push(a,b,c,b,d,c);
    }
  }
  function batch(key){
    const {points,indices,colors}=grids[key];
    const g=new THREE.BufferGeometry().setAttribute('position',new THREE.Float32BufferAttribute(points,3));
    g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
    g.setIndex(indices);
    g.computeVertexNormals();
    const solid=g.toNonIndexed();
    return sections[key].length ? mergeGeometries([...sections[key],solid]) : solid;
  }
  const unit=[0,1];
  const bands=[.31,.51,1.06,1.09,1.16,2.65,2.78,2.9,3,3.04];
  const finish=[navy,blue,ivory,cyan,trim,navy,ivory,ivory,ivory];
  const spans=steps(near?12:4,-.95,.95);
  const turn=steps(near?6:2,0,Math.PI/2);
  for(const end of [-1,1]) {
    for(let i=0;i<finish.length;i++) {
      const ys=bands.slice(i,i+2);
      patch(spans,ys,(z,y)=>face(end,z,y),end>0,finish[i]);
      for(const s of [-1,1]) {
        patch(turn,ys,(a,y)=>{
          const x=lerp(sideEnd,Math.abs(face(end,.95,y)[0]),Math.cos(a));
          return [end*x,y,s*lerp(.95,width(y),Math.sin(a))];
        },end===s,finish[i]);
      }
    }
  }
  // Fill the rounded ends of the roof with a flat centre and curved
  // shoulders. Do not span the wheel cutouts with a full-width box.
  patch([-sideEnd,sideEnd],[-width(3.04),width(3.04)],(x,z)=>[x,3.04,z],true,ivory);
  for(const end of [-1,1]){
    // Use identical edge samples to the top ring of the body.
    const points=spans.map(z=>face(end,z,3.04));
    for(const a of turn.slice(1)){
      const x=lerp(sideEnd,Math.abs(face(end,.95,3.04)[0]),Math.cos(a));
      const z=lerp(.95,width(3.04),Math.sin(a));
      points.push([end*x,3.04,z]);
      points.unshift([end*x,3.04,-z]);
    }
    const fan=[];
    for(let i=1;i<points.length;i++){
      const [a,b]=end>0?[i,i-1]:[i-1,i];
      fan.push(end*sideEnd,3.04,0,...points[a],...points[b]);
    }
    const g=new THREE.BufferGeometry().setAttribute('position',new THREE.Float32BufferAttribute(fan,3));
    g.computeVertexNormals();
    add(g,ivory);
  }
  box(0,.69,0,11.54,.72,1.81,seal);
  box(-.34,3.125,0,3.81,.22,1.71,ivory,.085);
  if(near){
    for(const x of [-1.26,.51]){
      box(x,3.245,0,1.43,.026,1.35,trim);
      for(let i=-4;i<=4;i++) box(x+i*.15,3.263,0,.069,.018,1.34,alloy);
    }
    for(const x of [-3.86,3.48]) box(x,3.09,0,.85,.1,.94,ivory,.042);
  }

  function wheelSet(){
    // One instanced mesh drives all four wheels. Keep their local axes
    // identical to the rolling cars so the same distance rule applies.
    sections.wheel=[];
    const point=(angle,radius,z)=>[radius*Math.cos(angle),radius*Math.sin(angle),z-track];
    const angles=steps(near?32:12,0,Math.PI*2);
    // Lathed radial sections. +Z outside, recessed wheel centre.
    const profile=near ? [
      [.48,.935,0x232425],[.48,1.202,0x202123],[.451,1.239,0x181b1f],
      [.417,1.248,0x292b2f],[.395,1.25,0x202226],[.31,1.243,seal],
      [.302,1.255,alloy],[.28,1.26,0xd2d4d3],[.249,1.219,0x63696b],
      [.176,1.212,0x9ba1a1],[.148,1.233,alloy],[.118,1.269,0x70797c],
    ] : [[.48,.935,trim],[.48,1.227,0x1f2123],[.29,1.227,trim],[.25,1.243,alloy]];
    for(let i=1;i<profile.length;i++) {
      const [r,z]=profile[i-1],[r2,z2,color]=profile[i];
      patch(angles,unit,(a,t)=>point(a,lerp(r,r2,t),lerp(z,z2,t)),false,color,'wheel');
    }
    function disc(cx,cy,z,r,color,count) {
      const g=new THREE.CircleGeometry(r,count);
      add(g.translate(cx,cy,z-track),color,'wheel');
    }
    const [r,z]=profile.at(-1);
    disc(0,0,z,r,alloy,near?24:12);
    if(near) {
      for(let i=0;i<10;i++){
        const a=i*Math.PI/5;
        const hole=point(a,.219,1.221);
        disc(hole[0],hole[1],1.221,.028,trim,8);
        const bolt=point(a+.29,.143,1.246);
        disc(bolt[0],bolt[1],1.246,.014,0x43484b,6);
      }
    }
    const wheel=batch('wheel');
    if(near) {
      const p=wheel.attributes.position;
      const rubber=new THREE.Int16BufferAttribute(new Int16Array(3*p.count),3,true);
      for(let i=0;i<p.count;i++){
        const x=p.getX(i)/tyre,y=p.getY(i)/tyre;
        if(x*x+y*y>.40) rubber.setXYZ(i,x,y,p.getZ(i)/.16);
      }
      wheel.setAttribute('rubberCoord',rubber);
    }
    delete sections.wheel;
    const model={running:{wheel,radius:tyre},axles:[axle,track]};
    return new RollingWheels(model,carMaterials.body,1);
  }

  for(const s of [-1,1]){
    // Side panels with real arches and an inset dark return above each tyre.
    const wall=(x,y,d=0)=>[x,y,s*(width(y)+d)];
    // Sample the break at the start of the lean so the belt cannot
    // peek through a distant door when its corners are simplified.
    const lean=(lo,hi)=>lo<1.16 && hi>1.16 ? [lo,1.16,hi] : [lo,hi];
    const side=(a,b,c,d,h,color)=>patch([a,b],lean(c,d),(x,y)=>wall(x,y,h),s<0,color);
    for(let i=2;i<finish.length;i++) side(-sideEnd,sideEnd,bands[i],bands[i+1],0,finish[i]);
    for(const [a,b] of [[-sideEnd,-3.56],[-2.44,2.44],[3.56,sideEnd]]){
      side(a,b,.31,.51,0,navy);
      side(a,b,.51,1.06,0,blue);
    }
    for(const x of [-axle,axle]){
      const arc=steps(near?20:8,0,Math.PI);
      const arch=(a,r,d)=>wall(x+Math.cos(a)*r,tyre+Math.sin(a)*r,d);
      patch(arc,unit,(a,t)=>wall(x+Math.cos(a)*.56,lerp(tyre+Math.sin(a)*.56,1.06,t)),s>0,blue);
      patch(arc,unit,(a,t)=>arch(a,.56,-.34*t),s>0,seal);
      patch(arc,unit,(a,t)=>arch(a,.534+.026*t,.004),s>0,trim);
      for(const sign of [-1,1]){
        patch([.31,tyre],[-.34,0],(y,d)=>wall(x+sign*.56,y,d),s===sign,seal);
        side(x+sign*.547-.013,x+sign*.547+.013,.31,tyre,.004,trim);
      }
    }

    // Tilted window band, three double doors facing the kerb and
    // a continuous blue/cyan flank motif between the axles.
    function pane(a,b,lo,hi,d,r){
      const ys=near?[lo,lo+r*.3,...lean(lo+r,hi-r),hi-r*.3,hi]:lean(lo,hi);
      patch(unit,ys,(u,y)=>{
        const inset=near?Math.max(0,r-Math.min(y-lo,hi-y)):0;
        const c=r-Math.sqrt(Math.max(0,r*r-inset*inset));
        return wall(lerp(a+c,b-c,u),y,d);
      },s<0,0xffffff,'glass');
    }
    for(let i=-4;i<=4;i++){
      const x=i*1.215;
      if(s>0 && i%4===0){
        side(x-.618,x+.618,.304,2.618,.014,seal);
        side(x-.575,x+.575,1.068,1.115,.026,trim);
        for(const center of [x-.294,x+.294]){
          pane(center-.254,center+.254,.52,2.543,.021,.081);
          if(near){
            side(center-.255,center+.255,.689,.712,.026,alloy);
            side(center-.006,center+.006,.38,.456,.024,alloy);
          }
        }
        side(x-.56,x+.56,.329,.372,.024,0xf5b530);
        if(near) {
          side(x-.578,x+.578,.403,.409,.028,alloy);
          side(x-.009,x+.009,.423,2.523,.029,0x45494a);
          side(x-.633,x-.62,.321,2.54,.021,alloy);
        }
      } else {
        pane(x-.572,x+.572,1.214,2.576,.012,.085);
        if(near) {
          side(x-.575,x+.575,2.257,2.287,.018,trim);
          side(x+.061,x+.082,2.28,2.576,.018,seal);
          side(x-.54,x+.54,1.183,1.197,.008,0x48555b);
        }
      }
    }
    for(const dir of [-1,1]){
      const xs=steps(near?8:3,s>0?.626:0,2.401);
      const swoop=(x,t)=>wall(dir*x,.61+.24*Math.sin((Math.max(.49,x)-1.43)*1.67)+t,.004);
      patch(xs,[0,.107],swoop,s!==dir,ivory);
      patch(xs,[.123,.153],swoop,s!==dir,cyan);
    }
    if(near){
      for(const x of [-4.037,-2.11,2.11,4.037]){
        side(x-.063,x+.063,.397,.449,.012,amber);
        side(x-.11,x+.11,.379,.389,.012,seal);
      }
      for(const x of [-1.31,1.31]) {
        side(x-.007,x+.007,.343,1.019,.009,trim);
        side(x+.045,x+.155,.953,.98,.009,alloy);
      }
      for(let i=0;i<4;i++) box(-.34,3.077+i*.036,s*.857,3.35,.019,.012,trim);
      for(const x of [-4.75,-1.34,1.34,4.75]) side(x-.055,x+.055,2.83,2.875,.006,amber);
      if(s<0) for(let i=0;i<6;i++) side(-5.28,-4.03,.58+i*.066,.616+i*.066,.006,trim);
    }
    box(5.421,2.686,s*1.371,.119,.071,.48,trim);
    box(5.48,2.439,s*1.553,.149,.55,.248,trim,.064);
    if(near){
      box(5.401,2.49,s*1.553,.019,.348,.192,0xffffff,0,'glass');
      box(5.401,2.26,s*1.553,.019,.087,.192,0xffffff,0,'glass');
    }
  }
  // Wrap the front and rear glazing, lamp clusters, grilles and wipers
  // around the end caps rather than drawing flat cards across the corners.
  for(const end of [-1,1]){
    const front=end>0;
    const panel=(a,b,y0,y1,depth,color,key='body',n=1)=>{
      patch(steps(n,a,b),[y0,y1],(z,y)=>face(end,z,y,depth),front,color,key);
    };
    const rows=front?[1.11,1.19,2.374,2.424]:[1.392,1.474,2.469,2.53];
    patch(spans,rows,(z,y)=>{
      const edge=y===rows[0] || y===rows[3];
      return face(end,z*(edge?.909:.987),y,.014);
    },front,0xffffff,'glass');
    if(front) {
      panel(-.95,.95,2.44,2.826,.013,seal,'body',near?12:4);
      panel(-.58,.58,.607,.917,.01,trim,'body',near?8:4);
      panel(-.549,.549,.832,.859,.02,alloy,'body',near?8:4);
      if(near){
        for(let i=0;i<3;i++) panel(-.547,.547,.641+i*.061,.658+i*.061,.018,0x65717b,'body',8);
        // A soft brow under the windscreen.
        patch(spans,unit,(z,t)=>face(1,z,1.023+.059*z*z+.023*t,.018),true,alloy);
        panel(-.017,.017,1.119,2.42,.023,trim);
      }
    } else {
      panel(-.601,.601,.578,.96,.014,trim,'body',near?6:3);
      if(near){
        for(let i=0;i<6;i++) panel(-.586,.586,.601+i*.061,.618+i*.061,.023,0x567385,'body',6);
        panel(-.244,.244,2.72,2.784,.013,0xed332d,'rear',3);
        for(let i=0;i<3;i++) panel(-.91,.91,1.206+i*.054,1.238+i*.054,.011,seal,'body',8);
      }
    }
    panel(-.233,.233,.354,.502,.037,ivory,'body',4);
    panel(-.233,.233,.477,.502,.04,blue,'body',4);
    for(const s of [-1,1]){
      // Outboard lamps rise into the corner. Share the fleet's actual
      // night intensity, keeping the amber marker and bezel unlit.
      const light=front?'front':'rear';
      const cluster=(a,b,c,d,h,color,key)=>{
        const rise=front && c>.5 && d<1 ? .24 : 0;
        patch(steps(near?3:1,a,b),[c,d],(z,y)=>face(end,s*z,y+rise*(z-.625),h),front===(s>0),color,key);
      };
      cluster(.625,.95,.598,.942,.019,seal);
      cluster(.653,.921,.661,.783,.026,front?0xc9d5d3:0xa01811,light);
      cluster(.652,.924,.811,.902,.028,front?0xf6f6eb:0xf3381a,light);
      cluster(.647,.936,.611,.643,.028,amber);
      cluster(.756,.887,.413,.457,.031,front?0xf7ecd9:0xb3150c,light);
      if(near){
        cluster(.626,.944,.954,.971,.019,alloy);
        cluster(.762,.778,.648,.801,.032,trim);
        cluster(.699,.79,2.839,2.882,.014,front?amber:0xd92b18);
        if(front) {
          patch(steps(5,.087,.868),[0,.025],(z,t)=>face(1,s*z,1.255+z*.077+t,.036),s>0,trim);
          patch(steps(4,.129,.532),[0,.02],(z,t)=>face(1,s*z,1.046+z*.427+t,.041),s>0,trim);
        }
      }
    }
  }

  const model=new THREE.Group();
  const wheels=wheelSet();
  model.add(wheels.mesh);
  model.userData.roll=bindWheels(wheels);
  model.userData.roll(0);
  for(const key of Object.keys(sections)){
    const mesh=new THREE.Mesh(batch(key),carMaterials[key]);
    mesh.name='bus-'+key;
    mesh.castShadow=key==='body';
    mesh.receiveShadow=true;
    model.add(mesh);
  }
  return model;
}

// PlaneGeometry's right hand side faces -Z when viewed head on. Reproject
// vertices onto the same end cap to maintain an even inset at every angle.
function destination(){
  const c=document.createElement('canvas');
  c.width=384; c.height=64;
  const ctx=c.getContext('2d');
  ctx.fillStyle='#101412';ctx.fillRect(0,0,384,64);
  ctx.textAlign='center';ctx.font='bold 53px monospace';ctx.fillStyle='#ffba42';
  ctx.fillText('RIVERA',192,52);
  const map=new THREE.CanvasTexture(c);
  map.colorSpace=THREE.SRGBColorSpace;
  const g=new THREE.PlaneGeometry(1.79,.323,12);
  const p=g.attributes.position;
  for(let i=0;i<p.count;i++) p.setXYZ(i,...face(1,-p.getX(i),2.63+p.getY(i),.023));
  g.computeVertexNormals();
  return new THREE.Mesh(g,new THREE.MeshBasicMaterial({map}));
}

export function urbanBus() {
  const bus=new THREE.LOD();
  bus.name="urban-bus";
  const patch=new THREE.PlaneGeometry(12.4,3.16).rotateX(-Math.PI/2).translate(0,.025,0);
  patch.setAttribute('tyreCenter',new THREE.Float32BufferAttribute([axle,track,axle,track,axle,track,axle,track],2));
  const contact=new THREE.Mesh(patch,carMaterials.contact);
  contact.userData.noAO=true;
  bus.add(contact);
  const close=busModel(true),far=busModel(false);
  bus.addLevel(close,0);
  bus.addLevel(far,65,.1);
  let lastDistance=0;
  bus.userData.roll=distance=>{
    if(lastDistance===distance) return;
    lastDistance=distance;
    close.userData.roll(distance);
    far.userData.roll(distance);
  };
  bus.add(destination());
  bus.rotation.order='YZX';
  return bus;
}
