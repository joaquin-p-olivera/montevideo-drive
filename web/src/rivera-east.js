// Rivera from the last Diamantis tower to Asturias. Local s,t axes and
// builder contract as in solano.js. Evidence in docs/buceo/rivera.
import { METAL, RAIL, GRILLE, SHUTTER } from './exterior.js';

const sand=0xc7bba7, ivory=0xd5d0c0, graphite=0x464744, zinc=0x777b78;
export const riveraEast = [
  [900,83.03,100.32,81.98,111.79,13.38,recesses,1,13.30],
  [903,82.06,111.81,80.11,114.47,16.49,balconies,1],
  [903,80.11,114.47,80.81,118.11,16.49,service,1],
  [903,80.81,118.11,80.04,129.22,16.49,screens,1],
  [903,80.04,129.22,78.85,131.24,16.49,curve,1,16.48],
  [903,78.85,131.24,69.17,136.17,16.48,returnBays,1,16.46],
  [903,69.17,136.17,59.77,140.98,16.46,sideScreens,1,16.43],
  [903,59.77,140.98,54.2,143.81,16.43,service,1,16.42],
  [618,60.26,168.28,65.92,168.2,13.03,sideWing,1],
  [618,65.5,165.54,74.78,166.43,13.02,cornerWing,1,13.03],
  [618,74.78,166.43,73.55,185.79,13.03,whiteFlats,1,13.09],
];

// Use the very same accepted segments for excluding inferred balconies,
// window shaders and door props. A changed roof disables only its own row.
const builders=new Set(riveraEast.map(row=>row[6]));
export function riveraSegments(rows) {
  return rows.filter(row=>builders.has(row[6])).map(row=>row.slice(0,5));
}
export function nearFront(segments,id,s,t,radius) {
  return segments.some(([mesh,a,b,c,d])=>{
    if(id!==null && mesh!==id) return false;
    const u=c-a, v=d-b;
    const f=Math.max(0,Math.min(1,((s-a)*u+(t-b)*v)/(u*u+v*v)));
    return (s-a-u*f)**2+(t-b-v*f)**2 < radius*radius;
  });
}

function shutter(box,x,z,w,h,d) {
  box(x,z,d,w,h,.065,0xbab9ad,SHUTTER);
}
function rail(box,x,z,w,d) {
  box(x,z,d,w,.91,.05,graphite,RAIL);
  box(x,z+.91,d,w,.05,.07,zinc,METAL);
}
function grille(box,x,z,w,h,d) {
  box(x,z,d,w,h,.065,graphite,GRILLE);
  box(x,z+h,d,w,.06,.08,zinc,METAL);
}

function recesses(box,bay,w,sign,ground) {
  box(w/2,-.2,.04,w,13.55,.26,0xa39985);
  for(let i=0;i<3;i++) {
    const z=3.81+3.08*i;
    for(let j=0;j<3;j++) {
      const x=w*(j+.5)/3;
      bay(x,z,w/3-.45,2.58,.23,3);
      const h=[[.29,2.43,2.43],[1.4,.37,.27],[.22,2.22,.8]][i][j];
      shutter(box,x,z+2.56-h,w/3-.54,h,.39);
      rail(box,x,z,w/3-.28,.89);
    }
    box(w/2,z-.24,.56,w,.22,1.13,ivory);
  }
  for(let i=0;i<=3;i++) box(.16+(w-.32)*i/3,3.52,.56,.32,9.67,1.1,sand);
  box(w/2,12.91,.63,w,.29,1.4,sand);
  const g=ground();
  bay(w/2,g,w-.68,3.5-g,.26,6);
  grille(box,w/2,g,w,2.32,1.16);
}

// Five levels behind the rounded envelope. Keep one floor datum across
// the short chamfer, projecting galleries and the Arrascaeta return.
function podium(box,bay,w,ground) {
  box(w/2,-.37,-.05,w+.04,16.81,.69,ivory);
  const g=ground();
  bay(w/2,g,w-.38,3.09-g,.38,Math.ceil(w/2.1));
  box(w/2,g-.34,.95,w,.55,.17,sand);
  grille(box,w/2,g+.21,w,2.46,.95);
}
function balconies(box,bay,w,sign,ground) {
  podium(box,bay,w,ground);
  for(let i=0;i<5;i++) {
    const z=3.26+i*2.56;
    bay(w/2,z,w-.39,2.19,.43,2);
    box(w/2,z-.19,.82,w,.22,1.69,zinc);
    rail(box,w/2,z,w,1.62);
  }
}
function service(box,bay,w,sign,ground) {
  podium(box,bay,w,ground);
  for(let i=0;i<5;i++) {
    const z=3.96+i*2.56;
    bay(w*.57,z,1.12,1.34,.39,1);
    if(i===0 || i===2) {
      box(w*.22,z-.2,.58,.78,.52,.48,0xaaa99d,METAL);
      box(w*.22,z-.14,.83,.57,.39,.04,zinc,GRILLE);
    }
  }
}
function screens(box,bay,w,sign,ground) {
  podium(box,bay,w,ground);
  for(let i=0;i<5;i++) {
    const z=3.51+i*2.56;
    for(const f of [.16,.84]) {
      bay(w*f,z,w*.25,1.98,.37,3);
      if(f===.84 && i>0) shutter(box,w*f,z+.23,w*.24,1.74,.52);
      else rail(box,w*f,z,w*.25,.62);
    }
    for(const f of [.41,.59]) box(w*f,z,.39,w*.16,2.04,.12,0x6c6a61,SHUTTER);
  }
}
function curve(box,bay,w,sign,ground) {
  podium(box,bay,w,ground);
  for(let i=0;i<5;i++) bay(w/2,3.6+i*2.56,w-.34,1.86,.42,2);
}
function returnBays(box,bay,w,sign,ground) {
  podium(box,bay,w,ground);
  for(let i=0;i<5;i++) {
    const z=3.35+i*2.56;
    for(const x of [1.08,w-1.2]) bay(x,z+.47,1.04,1.31,.4,1);
    bay(w*.64,z,2.97,2.13,.44,3);
    box(w*.64,z-.18,.79,3.21,.2,1.68,ivory);
    rail(box,w*.64,z,3.21,1.57);
  }
}
function sideScreens(box,bay,w,sign,ground) {
  podium(box,bay,w,ground);
  for(let i=0;i<5;i++) {
    const z=3.53+i*2.56;
    for(const f of [.28,.72]) {
      bay(w*f,z,w*.39,2,.43,3);
      box(w*f,z+.14,.62,w*.39,1.87,.06,zinc,RAIL);
    }
  }
}

// Opposite corner. Three upper rows, red entrance brow and long
// horizontal openings along Arrascaeta.
function wing(box,bay,w,ground,columns) {
  box(w/2,-.3,-.06,w+.04,13.32,1.14,0xcac8bd);
  const g=ground();
  bay(w/2,g,w-.48,3.22-g,.61,Math.ceil(w/2.1));
  for(let j=0;j<columns;j++) {
    const x=w*(j+.5)/columns;
    box(j*w/columns+.16,g-.25,.77,.31,3.61-g,.68,ivory);
    for(let i=0;i<3;i++) {
      const z=4.08+i*2.99;
      const width=w/columns*.61;
      bay(x,z,width,1.63,.62,2);
      if((i+j)%3!==1) shutter(box,x,z+.21,width-.14,1.39,.77);
    }
  }
}
function whiteFlats(box,bay,w,sign,ground) {
  wing(box,bay,w,ground,6);
  box(2.12,2.9,1.11,4.24,.43,1.54,0x813e34,METAL);
}
function cornerWing(box,bay,w,sign,ground) {
  wing(box,bay,w,ground,3);
  box(w-1.86,2.9,1.11,3.72,.43,1.54,0x813e34,METAL);
}
function sideWing(box,bay,w,sign,ground) {
  wing(box,bay,w,ground,2);
}
