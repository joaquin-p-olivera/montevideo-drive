import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {CAR_TYPES,carContact} from './carmodels.js';

// Screen and roof endpoints, B-pillars, tumblehome and belt in metres.
// The offline GLB builder uses these same hard points for close vehicles.
export const profiles={
  suv:   {foot:[-1.96,1.11],crown:[-1.58,.26],post:-.26,slope:.094,rake:.18,waist:1.047,low:.238},
  sedan: {foot:[-1.60,1.18],crown:[-.79,.27],post:-.21,slope:.078,rake:.24,waist:.918,low:.173},
  hatch: {foot:[-1.731,1.025],crown:[-1.205,.154],post:-.29,slope:.115,rake:.20,waist:.887,low:.173},
  van:   {foot:[-2.015,1.377],crown:[-1.889,.748],post:.04,slope:0,rake:.104,waist:1.046,low:.184},
  pickup:{foot:[-.965,1.335],crown:[-.785,.61],post:.092,slope:.039,rake:.148,waist:1.166,low:.275},
  wagon: {foot:[-2.061,1.168],crown:[-1.748,.308],post:-.199,slope:.071,rake:.192,waist:.937,low:.173},
};

const {cos,sin,PI}=Math;
const mix=THREE.MathUtils.lerp;
const white=[1,1,1], trim=[.014,.017,.022], dark=[.005,.007,.009];
const glass=[.48,.56,.60], alloy=[.235,.25,.26];

// One indexed geometry per existing material. Share normals within a curved
// sheet, splitting only at panel folds. Each row runs from left to right.
class Sheet {
  xyz=[];
  rgb=[];
  indices=[];

  patch(rows,color,flip=false) {
    const stride=rows[0].length;
    for(const [j,row] of rows.entries()) for(const [i,p] of row.entries()) {
      const d=this.xyz.length/3;
      this.xyz.push(...p);
      this.rgb.push(...color);
      if(!i || !j) continue;
      const a=d-stride-1,b=a+1,c=d-1;
      if(flip) this.indices.push(a,c,b,b,c,d);
      else this.indices.push(a,b,c,b,d,c);
    }
  }

  // Zip two rows with different numbers of points, in increasing X.
  bridge(lower,upper,color,flip) {
    const a=this.xyz.length/3,b=a+lower.length;
    for(const p of [...lower,...upper]) {
      this.xyz.push(...p);
      this.rgb.push(...color);
    }
    let i=0,j=0;
    while(i<lower.length-1 || j<upper.length-1) {
      const down=j===upper.length-1 || (i<lower.length-1 && lower[i+1][0]<upper[j+1][0]);
      const x=a+i, y=down?x+1:b+j+1, z=b+j;
      if(down) i++;
      else j++;
      if(flip) this.indices.push(x,z,y);
      else this.indices.push(x,y,z);
    }
  }

  geometry() {
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(this.xyz,3));
    g.setAttribute('color',new THREE.Float32BufferAttribute(this.rgb,3));
    g.setIndex(this.indices);
    g.computeVertexNormals();
    return g;
  }
}

const signs=[-1,1];
const across=[-1,-.72,0,.72,1];

// Twelve tread facets retain the contact point and a circular silhouette
// even in the closest frame of a distance transition. Wheels at this level
// are fixed to the chassis for both moving and parked batches.
function wheel(body,x,r,z,s) {
  const circle=(radius,offset)=>Array.from({length:13},(_,i)=>{
    const a=PI*i/6;
    return [x+radius*cos(a),r+radius*sin(a),z+s*offset];
  });
  body.patch([circle(r,-.10),circle(r,.10)],trim,s<0);
  body.patch([circle(r,.10),circle(.66*r,.112)],trim,s<0);
  const hub=body.xyz.length/3;
  body.xyz.push(x,r,z+s*.1);
  body.rgb.push(...trim);
  for(const [i,p] of circle(.66*r,.112).entries()) {
    body.xyz.push(...p);
    body.rgb.push(...alloy);
    if(i===0) continue;
    if(s<0) body.indices.push(hub,hub+i+1,hub+i);
    else body.indices.push(hub,hub+i,hub+i+1);
  }
}

export function distantCar(type,detail=false) {
  const t=CAR_TYPES[type], {foot,crown,post,rake,waist,low}=profiles[type];
  const {axles}=carContact(t), [a,track]=axles;
  const end=t.L/2-.165,w=t.W/2,r=t.r,suv=type==='suv'||t.bed;
  const arch=r+(suv?.062:.054);
  const bottom=x=>low+.053*(x/end)**6;
  const belt=x=>t.bed && x<0 ? waist :
    waist-.042*x-.122*Math.max(0,x/end)**4-.063*Math.max(0,-x/end)**4;
  const width=x=>w-.085*(x/end)**10;
  const paint=new Sheet(),panes=new Sheet(),body=new Sheet(),front=new Sheet(),rear=new Sheet();
  const plates=[];

  // Keep the tyre opening cut through the paint instead of overlapping the
  // silhouette with a black disc. The liner falls behind the tyre centre.
  const stations=[[-end,bottom(-end)]];
  for(const axle of [-a,a]) {
    const rim=Array.from({length:7},(_,i)=>[axle-arch*cos(PI*i/6),r+arch*sin(PI*i/6)]);
    stations.push([axle-arch-.025,bottom(axle-arch-.025)],...rim,[axle+arch+.025,bottom(axle+arch+.025)]);
    for(const s of signs) {
      body.patch([rim.map(([x])=>[x,bottom(x),s*(w-.27)]),rim.map(([x,y])=>[x,y,s*(w-.27)])],dark,s<0);
      body.patch([w-.27,w-.025].map(d=>rim.map(([x,y])=>[x,y,d*s])),dark,s<0);
      wheel(body,axle,r,s*track,s);
    }
  }
  stations.push([end,bottom(end)]);
  body.patch(signs.map(s=>signs.map(q=>[q*end,low,s*(w-.16)])),dark);

  // The screen, roof panel and side panes all meet at the same posts.
  const side=(u,v,s)=>{
    const edge=k=>mix(foot[k],crown[k],v)+(k?1:-1)*.06*sin(PI*v);
    const x=mix(edge(0),edge(1),u);
    const top=t.H-.052-(type==='sedan'?.194:suv?.106:.176)*(u-.55)**2;
    return [x,mix(belt(x),top,v)+.036*sin(PI*v),s*(mix(width(x)-.073,w-rake,v)+.036*sin(PI*v))];
  };
  const screen=(k,v)=>across.map(f=>{
    const [x,y,z]=side(k,v,1);
    return [x+(k?1:-1)*(.118-.056*v)*(1-f*f),y+mix(.037,.052,v)*(1-f*f),f*z];
  });
  let roofEdge;
  for(const s of signs) {
    const panel=(v,x)=>{
      const u=(x-side(0,v,s)[0])/(side(1,v,s)[0]-side(0,v,s)[0]);
      return side(u,v,s);
    };
    const row=v=>{
      const x=post-.056*v;
      return [side(0,v,s),side(t.box?.13:.16-.06*v,v,s),panel(v,x-.065),
        panel(v,x+.065),side(.94,v,s),side(1,v,s)];
    };
    const lo=row(.08), mid=row(.52),hi=row(.91);
    paint.patch([row(0),lo],white,s<0);
    paint.patch([hi,row(1)],white,s<0);
    for(const [i,key] of [paint,t.box?paint:panes,body,panes,paint].entries()) {
      const band=[lo,mid,hi].map(line=>line.slice(i,i+2));
      key.patch(band,key===panes?glass:key===paint?white:dark,s<0);
    }
    // Join fine arch stations to the same roof and glass vertices to
    // close subpixel cracks even when the car is viewed at road level.
    roofEdge=row(1);
    const flank=(x,h)=>s*(width(x)-.073*h**8-.086*(1-h)**5);
    const edge=stations.map(([x,y])=>[x,y,flank(x,(y-bottom(x))/(belt(x)-bottom(x)))]);
    const shoulder=stations.map(([x])=>[x,mix(bottom(x),belt(x),.84),flank(x,.84)]);
    const waistline=[[-end,belt(-end),flank(-end,1)],...row(0),[end,belt(end),flank(end,1)]];
    paint.patch([edge,shoulder],white,s<0);
    paint.bridge(shoulder,waistline,white,s<0);
  }
  const roof=roofEdge.map(([x,y,z],i)=>{
    const u=(x-crown[0])/(crown[1]-crown[0]);
    if(i===0 || i===roofEdge.length-1) return screen(i?1:0,1);
    return across.map(f=>[x+(2*u-1)*.062*(1-f*f),y+.052*(1-f*f),z*f]);
  });
  paint.patch(roof,white);
  if(detail && (type==='suv' || type==='wagon')) for(const s of signs) {
    const rail=(lift,offset)=>roofEdge.map(([x,y,z],i)=>{
      const height=i===0 || i===roofEdge.length-1 ? .008 : .058;
      return [x,y+height+lift,s*(z-.055+offset)];
    });
    body.patch([rail(-.021,.021),rail(.021,.021)],alloy,s<0);
    body.patch([rail(.021,.021),rail(.021,-.021)],alloy,s<0);
  }

  for(const s of signs) {
    const k=s>0?1:0;
    const face=(f,h,offset=0)=>{
      const bow=.165-.111*(1-h)**4-(k?.068:.046)*h**5;
      return [s*(end+bow*(1-f**4)+offset),mix(bottom(end*s),belt(end*s),h)+.037*(1-f*f)*h,
        f*(width(end*s)-.073*h**8-.086*(1-h)**5)];
    };
    const bumper=h=>across.map(f=>face(f,h));
    body.patch([bumper(0),bumper(suv?.212:.134)],trim,k===1);
    paint.patch([bumper(suv?.212:.134),bumper(.55),bumper(.84),bumper(1)],white,k===1);
    paint.patch([screen(k,0),screen(k,.08)],white,k===1);
    const solid=t.box&&!k;
    (solid?paint:panes).patch([screen(k,.08),screen(k,.52),screen(k,.91)],solid?white:glass,k===1);
    paint.patch([screen(k,.91),screen(k,1)],white,k===1);
    if(solid) {
      // Tall lamps along the two cargo doors distinguish the van in traffic.
      for(const q of signs) {
        const strip=(f,v)=>{
          const [x,y,z]=side(0,v,1);
          return [x-(.118-.056*v)*(1-f*f)-.018,y+.016,q*z*f];
        };
        rear.patch([.08,.52,.82].map(v=>[strip(.75,v),strip(.88,v)]),[.53,.012,.009],q<0);
      }
    }
    if(t.bed && !k) {
      // Raised loading rails and a recessed liner visible from drone height.
      const lips=[bumper(1),screen(0,0)];
      const floor=lips.map(row=>row.map(([x,,z])=>[x,waist-.29,z]));
      body.patch(floor,trim);
      for(const j of [0,4]) {
        const inner=lips.map(row=>[row[j][0],row[j][1],Math.sign(row[j][2])*.69]);
        paint.patch([lips.map(row=>row[j]),inner],white,j===0);
        body.patch([inner,inner.map(([x,,z])=>[x,waist-.29,z])],dark,j===0);
      }
      for(const j of [0,1]) body.patch([floor[j],lips[j]],dark,j===0);
      if(detail) {
        const steel=[.075,.087,.095];
        for(const q of signs) {
          const hoop=[[-1.22,waist,q*.72],[-1.09,1.65,q*.61]];
          body.patch(signs.map(v=>hoop.map(([x,y,z])=>[x+.042*v,y,z])),steel,q>0);
          body.patch(signs.map(v=>hoop.map(([x,y,z])=>[x,y,z+.042*v])),steel);
        }
        body.patch(signs.map(v=>signs.map(q=>[-1.09+.042*v,1.65,q*.61])),steel);
        body.patch(signs.map(v=>signs.map(q=>[-1.13,1.65+.042*v,q*.61])),steel);
      }
    } else paint.patch([screen(k,0),bumper(1)],white,!k);

    // Grille and swept lamps follow the rounded front and rear valances.
    if(k) body.patch([.19,.55,.78].map(h=>[-.50,0,.50].map(f=>face(f,h,.029))),dark,true);
    for(const q of signs) {
      const band=(h,depth)=>[.5,.74,1].map(f=>face(q*f,h+f*.085,depth));
      body.patch([band(.55,.023),band(.774,.023)],k?[.052,.074,.091]:[.24,.008,.012],q===s);
      (k?front:rear).patch([band(.636,.035),band(.734,.035)],
        k?[.81,.88,.95]:[.76,.014,.012],q===s);
    }
    const [x,y]=face(0,.447,.043);
    plates.push(new THREE.PlaneGeometry(.511,.12).rotateY(s*PI/2).translate(x,y,0));
  }
  const model={paint:paint.geometry(),body:body.geometry(),glass:panes.geometry(),
    front:front.geometry(),rear:rear.geometry(),plate:mergeGeometries(plates)};
  const seams=new Float32Array(paint.xyz.length).fill(10);
  model.paint.setAttribute('doorJoints',new THREE.BufferAttribute(seams,3));
  Object.defineProperty(model,'axles',{value:axles});
  return model;
}
