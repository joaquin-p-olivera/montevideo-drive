// Procedural car bodies modelled on the usual Montevideo fleet (small hatchbacks and sedans, compact SUVs,
// pickups, small vans): a lofted, rounded body with tumblehome, glazing, pillars, bumpers, lights, plates,
// mirrors and wheels with rims. Output matches cars.js parts: paint (tinted per car), body, front, rear lights.
// Cars face +X, sit on y = 0, z is the lateral axis.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// L length, W width, H height, wb wheelbase, r wheel radius, sill (body bottom), belt (window line),
// hood (front deck height), deck (rear deck height), cab [rear, front] of the roof in units of L/2,
// shield/back: windshield and rear window run (m), bed: open cargo bed length (pickups), box: van body
export const CAR_TYPES = {
  hatch: { L: 3.95, W: 1.70, H: 1.47, wb: 2.50, r: 0.30, sill: 0.30, belt: 0.92, hood: 0.86, deck: 0.95, cab: [-0.88, 0.12], shield: 0.85, back: 0.28 },
  sedan: { L: 4.45, W: 1.74, H: 1.47, wb: 2.60, r: 0.31, sill: 0.30, belt: 0.93, hood: 0.86, deck: 0.98, cab: [-0.55, 0.15], shield: 0.85, back: 0.55 },
  suv: { L: 4.30, W: 1.79, H: 1.63, wb: 2.62, r: 0.34, sill: 0.42, belt: 1.05, hood: 1.0, deck: 1.07, cab: [-0.84, 0.15], shield: 0.75, back: 0.30 },
  pickup: { L: 5.30, W: 1.85, H: 1.80, wb: 3.08, r: 0.37, sill: 0.48, belt: 1.15, hood: 1.10, deck: 1.10, cab: [-0.25, 0.22], shield: 0.70, back: 0.05, bed: true },
  van: { L: 4.40, W: 1.76, H: 1.85, wb: 2.70, r: 0.31, sill: 0.34, belt: 1.05, hood: 0.98, deck: 1.80, cab: [-0.98, 0.42], shield: 0.55, back: 0.02, box: true },
};

const BLACK = [0.012,0.014,0.017], TRIM = [.033,.038,.044], SILVER = [.52,.54,.55], WHITE = [1,1,1];

function part(geometry, color) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  g.deleteAttribute('uv');
  const data = new Float32Array(g.attributes.position.count*3);
  for(let i=0;i<data.length;i+=3) data.set(color,i);
  g.setAttribute('color',new THREE.BufferAttribute(data,3));
  return g;
}

function box(w,h,d,x,y,z,color=BLACK) {
  return part(new THREE.BoxGeometry(w,h,d).translate(x,y,z),color);
}

// Join two profiles sampled in the same order. Flip the winding on the
// opposite flank, keeping smooth normals inside each stamped panel.
function strip(first, second, flip, color=WHITE) {
  const g=new THREE.BufferGeometry(), idx=[];
  g.setAttribute('position',new THREE.Float32BufferAttribute([...first,...second].flat(),3));
  for(let i=0,n=first.length;i<n-1;i++) idx.push(i,i+1,i+n, i+n,i+1,i+n+1);
  g.setIndex(flip ? idx.reverse() : idx);
  g.computeVertexNormals();
  return part(g,color);
}

function wheel(body,x,z,r,side,near) {
  const disc=(radius,width,offset,color,segments=near?28:12)=>{
    const g=new THREE.CylinderGeometry(radius,radius,width,segments).rotateX(Math.PI/2);
    body.push(part(g.translate(x,r,z+side*offset),color));
  };
  disc(r,.213,0,BLACK);
  disc(r*.65,.014,.108,near?TRIM:SILVER);
  if(!near) return;
  const face=z+side*.119;
  for(const [radius,tube,color] of [[.86,.09,BLACK],[.64,.037,SILVER]]) {
    body.push(part(new THREE.TorusGeometry(r*radius,r*tube,4,24).translate(x,r,face),color));
  }
  for(let i=0;i<7;i++){
    const a=i*2*Math.PI/7;
    const spoke=new THREE.BoxGeometry(r*.113,r*.52,.025).translate(.007,r*.36,0);
    body.push(part(spoke.rotateZ(a).translate(x,r,face),SILVER));
  }
  disc(r*.18,.029,.12,SILVER,12);
  disc(r*.095,.009,.137,TRIM,10);
}

// Local +X is forward. Separate glass panels keep their tint when the
// instanced paint color changes. The far version keeps the same silhouette.
export function buildCarModel(type,near=true) {
  const t=CAR_TYPES[type], l=t.L/2, w=t.W/2;
  const paint=[],body=[],glass=[],front=[],rear=[],plate=[];
  const axles=[-t.wb/2,t.wb/2];
  const belt=t.belt, low=t.sill*.68;
  const width=x=>w*(1-.105*Math.pow(Math.abs(x/l),10));
  const shoulder=x=>belt-(x>0?.165:.065)*Math.pow(Math.abs(x/l),4);
  const roofRear=t.cab[0]*l,roofFront=t.cab[1]*l;
  const back=Math.max(-l+.04,roofRear-t.back), windshield=roofFront+t.shield;
  const pillar=t.box?roofFront-.72:(roofRear+roofFront)*.5;
  const cabin=[back,back+.16,pillar-.055,pillar+.055,windshield-.12,windshield];
  const stations=[...cabin,-l,-l+.09,-l+.25,0,l-.25,l-.09,l];
  for(const x of axles){
    stations.push(x-t.r-.065,x+t.r+.065); const count=near?14:6;
    for(let i=0;i<=count;i++) stations.push(x+(t.r+.049)*Math.cos(Math.PI*i/count));
  }
  stations.sort((a,b)=>a-b);
  const fender=x=>{
    const dx=Math.abs(Math.abs(x)-t.wb/2);
    return dx<=t.r+.0491 ? t.r+Math.sqrt(Math.max(0,(t.r+.049)**2-dx**2)) : low;
  };

  const roofWidth=w*(t.box?.94:.82);
  for(const s of [-1,1]){
    const line=(y,z)=>stations.map(x=>[x,y(x),s*z(x)]);
    const bottom=line(fender,x=>width(x)-.028);
    const crease=line(x=>shoulder(x)-.052,width);
    const edge=line(shoulder,x=>width(x)-.046);
    paint.push(strip(bottom,crease,s<0),strip(crease,edge,s<0));
    body.push(strip(bottom,line(fender,x=>width(x)-.23),s>0,BLACK));
    for(const x of axles) {
      wheel(body,x,s*(width(x)-.132),t.r,s,near);
      body.push(box(t.r*2+.14,t.r*1.5,.04,x,t.r*1.36,s*(width(x)-.252),BLACK));
      if(near){
        const arc=stations.filter(u=>Math.abs(x-u)<t.r+.05);
        const lip=height=>arc.map(u=>[u,fender(u)+height,s*(width(u)-.022)]);
        body.push(strip(lip(0),lip(.031),s<0,TRIM));
      }
    }
    body.push(box(t.wb-2*t.r-.07,.086,.062,0,low,s*(w-.052),TRIM));
    // Split windscreen, side glass and roof at the actual window belt.

    const rearTop=[roofRear,t.H-.05,s*roofWidth], frontTop=[roofFront,t.H-.05,s*roofWidth];

    const sidePoint=(x,top)=>[x,top?t.H-.05:shoulder(x),s*(top?roofWidth:width(x)-.046)];
    const lower=cabin.map(x=>sidePoint(x,false));
    const upper=[rearTop,sidePoint(roofRear+.19,true),sidePoint(pillar-.055,true),sidePoint(pillar+.055,true),sidePoint(roofFront-.115,true),frontTop];
    [paint,t.box?paint:glass,body,glass,paint].forEach((target,i)=>{
      const xs=stations.filter(x=>x>=cabin[i] && x<=cabin[i+1]);
      const base=xs.map(x=>sidePoint(x,false));
      const rim=xs.map(x=>{
        const f=(x-cabin[i])/(cabin[i+1]-cabin[i]);
        return upper[i].map((v,j)=>v+(upper[i+1][j]-v)*f);
      });
      const blend=f=>base.map((p,j)=>p.map((v,k)=>v+(rim[j][k]-v)*f));
      if(target===glass){
        const sill=blend(.064), lintel=blend(.89);
        body.push(strip(base,sill,s<0,BLACK),strip(lintel,blend(.93),s<0,BLACK));
        paint.push(strip(blend(.93),rim,s<0));
        glass.push(strip(sill,lintel,s<0));
      }else target.push(strip(base,rim,s<0,target===body?BLACK:WHITE));
    });
    if(near && t.box) {
      body.push(box(1.92,.052,.043,-.91,belt-.08,s*(w-.013),TRIM));
      body.push(box(.02,.6,.02,-1.75,belt+.31,s*(w-.061),TRIM));
    }
    if(near && (type==='suv'||t.box)) {
      body.push(box(roofFront-roofRear-.18,.038,.043,(roofRear+roofFront)*.5,t.H+.026,s*(roofWidth-.12),TRIM));
      for(const x of [roofRear+.2,roofFront-.2]) body.push(box(.16,.08,.045,x,t.H-.025,s*(roofWidth-.12),TRIM));
    }
    const mirrorX=windshield-.24;
    body.push(box(.14,.055,.17,mirrorX,belt+.045,s*w,TRIM));
    paint.push(box(.145,.107,.178,mirrorX,belt+.09,s*(w+.098),WHITE));
    if(near){
      body.push(box(.125,.078,.012,mirrorX,belt+.09,s*(w+.19),TRIM));
      body.push(box(t.wb-.3,.026,.032,0,belt-.028,s*(w-.012),TRIM));
      for(const x of [pillar,back+.12,...(t.box?[]:[windshield-.08])]){
        const start=fender(x)+.036, end=shoulder(x)-.058;
        const offset=y=>width(x)-.028*(1-(y-fender(x))/(end-fender(x)))+.002;
        body.push(strip([[x,start,s*offset(start)],[x+.012,start,s*offset(start)]],
          [[x,end,s*offset(end)],[x+.012,end,s*offset(end)]],s<0,TRIM));
      }
      for(const x of [pillar+.19,...(t.box?[]:[back+.34])])
        body.push(box(.156,.032,.033,x,shoulder(x)-.125,s*width(x),SILVER));
    }
  }
  // Crown the roof, bonnet and deck across their width.
  const section=(x,y,rise,half)=>[-1,-.83,0,.83,1].map(q=>[x,y+rise*(1-q*q),q*half]);
  const deck=x=>section(x,shoulder(x),.025,width(x)-.046);
  const top=x=>section(x,t.H-.05,.05,roofWidth);
  const join=(target,a,b)=>target.push(strip(a,b,false,target===body?BLACK:WHITE));
  const panel=(a,b)=>{
    const xs=stations.filter(x=>x>=a && x<=b);
    // Share normals across profile stations so clearcoat highlights flow
    // along the hood, while preserving the seams at the windscreen.
    const g=new THREE.BufferGeometry(), triangles=[];
    g.setAttribute('position',new THREE.Float32BufferAttribute(xs.map(deck).flat(2),3));
    for(let i=1;i<xs.length;i++) for(let j=0;j<4;j++){
      const v=(i-1)*5+j;
      triangles.push(v,v+1,v+5,v+5,v+1,v+6);
    }
    g.setIndex(triangles);
    g.computeVertexNormals();
    paint.push(part(g,WHITE));
  };
  panel(-l,back);
  const rearAt=f=>deck(back).map((p,j)=>p.map((v,k)=>v+(top(roofRear)[j][k]-v)*f));
  join(paint,rearAt(0),rearAt(.1));
  join(body,rearAt(.1),rearAt(.154));
  join(t.box?paint:glass,rearAt(.154),rearAt(.884));
  join(body,rearAt(.884),rearAt(.91));
  join(paint,rearAt(.91),rearAt(1));
  if(near && (type==='suv'||type==='hatch')){
    paint.push(box(.17,.052,roofWidth*2,roofRear-.052,t.H-.046,0,WHITE));
    rear.push(box(.026,.027,.49,roofRear-.14,t.H-.058,0,[.55,.009,.009]));
  }
  join(paint,top(roofRear),top(roofFront));
  const wind=f=>top(roofFront).map((p,j)=>p.map((v,k)=>v+(deck(windshield)[j][k]-v)*f));
  join(paint,wind(0),wind(.055));
  join(body,wind(.055),wind(.081));
  join(glass,wind(.081),wind(.92));
  join(body,wind(.92),wind(1));
  panel(windshield,l);
  for(const s of [-1,1]){
    const x=s*l,h=shoulder(x);
    paint.push(strip(section(x,low,0,width(x)-.028),deck(x),s>0));
    body.push(box(.084,.099,t.W*.84,x,low+.03,0,TRIM));
    paint.push(box(.083,.052,t.W*.855,x,low+.097,0,WHITE));
    if(near) body.push(box(.021,.035,t.W*.7,x+s*.05,low+.026,0,BLACK));
    body.push(box(.04,.166,.55,x+s*.025,low+.194,0,BLACK));
    plate.push(new THREE.PlaneGeometry(.514,.122).rotateY(s*Math.PI/2).translate(x+s*.048,low+.194,0));
    for(const side of [-1,1]){
      const z=side*(width(x)-.213);
      body.push(box(.056,.183,.39,x,h-.115,z,TRIM));
      (s>0?front:rear).push(box(.042,.112,.334,x+s*.022,h-.107,z,s>0?[.84,.89,.96]:[.68,.014,.018]));
      if(near){
        body.push(box(.022,.028,.309,x+s*.044,h-.125,z,s>0?SILVER:[.98,.25,.075]));
        body.push(box(.028,.09,.195,x+s*.028,low+.183,z,BLACK));
        body.push(box(.022,.026,.139,x+s*.045,low+.177,z,s>0?SILVER:[.43,.01,.01]));
        if(s>0) {
          const bulb = new THREE.CylinderGeometry(.042,.042,.014,12).rotateZ(Math.PI/2);
          body.push(part(bulb.translate(l+.047,h-.093,z),SILVER));
        }
      }
    }
  }
  body.push(box(.069,.175,.745,l+.008,shoulder(l)-.13,0,BLACK));
  if(near) for(let i=0;i<4;i++) body.push(box(.01,.013,.711,l+.048,shoulder(l)-.191+i*.043,0,i===3?SILVER:TRIM));
  body.push(box(.035,.02,.34,-l-.02,shoulder(-l)-.12,0,SILVER));
  const result={};
  for(const [name,parts] of Object.entries({paint,glass,body,front,rear,plate})) result[name]=mergeGeometries(parts);
  if(near) result.contact=new THREE.PlaneGeometry(t.L*1.12,t.W*1.28).rotateX(-Math.PI/2).translate(0,.018,0);
  return result;
}
