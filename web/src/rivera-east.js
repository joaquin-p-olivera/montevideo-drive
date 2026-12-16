// Rivera from the last Diamantis tower to Asturias. Local s,t axes and
// builder contract as in solano.js. Evidence in docs/buceo/rivera.
import { BRICK, METAL, RAIL, GRILLE, SHUTTER } from './exterior.js';

const sand=0xc7bba7, ivory=0xd5d0c0, graphite=0x464744, zinc=0x777b78;
import { turquoise } from './velazco.js';
export const riveraEast = [
  [131,78.73,375.93,77.41,381.52,8.31,turquoise,-1,7.83],
  [597,200.95,87.32,196.32,120.23,13.56,assemblyHall,1,13.55],
  [597,196.32,120.23,176.14,118.1,13.55,passage,1,13.65],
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
  [500,100.62,223.95,98.81,232.46,6.42,redHouse,-1,6.4],
  [514,98.81,232.46,97.21,248.13,6.05,schoolFront,-1,6.08],
  [514,97.21,248.13,110.43,250.41,6.08,schoolReturn,-1,6.11],
  [616,70.45,215.32,69.52,225.25,8.21,creamHouse,1,8.37],
  [622,69.16,225.95,68.06,242.19,5.69,tiledHouse,1,5.43],
  [622,67.87,243.3,61.62,243.18,5.67,tiledSide,1,6.2],
  [622,61.31,247.16,59.69,243.88,3.71,lowReturn,1,3.67],
  [592,55.58,264.14,63.74,263.86,9.77,salmonReturn,1,12.17],
  [592,63.74,263.86,65.46,265.12,12.17,roundCorner,1,12.16],
  [592,65.46,265.12,64.36,269.99,12.16,salmonTower,1,12.02],
  [592,64.36,269.99,63.55,274.87,9.86,terrace,1,9.88],
  [593,63.35,275.58,60.97,284.93,7.66,garage,1,7.92],
  [287,93.9,273.18,92.31,280.11,6.39,stopHouse,-1,6.3],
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

// North side. Keep the existing gate gaps and stepped fence line.
function redHouse(box,bay,w) {
  box(w/2,-.2,.08,w,6.58,.43,0x914d3b);
  bay(w*.57,3.79,w*.65,1.4,.42,5);
  box(w*.57,5.19,.48,w*.65+.18,.1,.23,ivory);
  box(w/2,5.99,.63,w,.19,1.62,graphite,METAL);
  box(w*.16,.09,.36,2.14,5.89,.15,0x413936);
}

function banded(box,bay,w,n) {
  box(w/2,-.42,.07,w,6.45,.97,0xd2c6a5);
  box(w/2,2.75,.59,w,.19,.11,0x8f4737);
  box(w/2,5.79,.68,w,.16,.77,zinc,METAL);
  for(let i=0;i<n;i++) {
    const x=w*(i+.5)/n;
    bay(x,3.71,1.46,1.46,.65,2);
    bay(x,.95,1.54,1.23,.65,2);
    grille(box,x,.94,1.6,1.29,.84);
  }
}
function schoolFront(box,bay,w) {
  banded(box,bay,w,4);
  box(2,3.17,.92,.82,.54,.53,ivory,METAL);
  box(2,3.21,1.21,.61,.43,.05,graphite,GRILLE);
}
function schoolReturn(box,bay,w) {
  banded(box,bay,w,3);
  box(w-1.63,2.49,1.02,3.26,.22,1.64,0x934632,METAL);
}
function creamHouse(box,bay,w) {
  box(w/2,-.2,.09,w,8.45,.88,ivory);
  box(w/2,7.81,.73,w,.25,1.58,sand);
  for(let j=0;j<3;j++) bay(w*(j+.5)/3,5.32,1.76,1.96,.66,2);
  // The driveway shutter is already in props.houses.
  bay(w*.23,2.56,2.44,1.56,.62,3);
}

// The tiled hip roof is part of the city mesh. Stop the cladding below
// its eave rather than filling the roof triangle with a second storey.
function tiledHouse(box,bay,w) {
  box(w/2,-.25,.14,w,5.61,1.11,0xcebea2);
  box(w/2,5.22,.72,w,.15,.63,0x8f4936);
  for(const f of [.17,.48,.84]) {
    bay(w*f,2.19,2.78,2.63,.79,2);
    shutter(box,w*f,2.77,2.62,1.98,.94);
  }
}
function tiledSide(box,bay,w) {
  box(w/2,-.35,.02,w,5.98,1.41,sand);
  bay(w*.34,2.15,2.36,2.58,.81,2);
  shutter(box,w*.34,3.19,2.25,1.49,.95);
  box(w/2,5.39,.72,w,.14,.5,clay);
}
function lowReturn(box,bay,w) {
  box(w/2,-.35,.04,w,4.01,.62,sand);
  bay(w/2,1.25,2.36,1.91,.44,2);
  grille(box,w/2,1.22,2.46,1.99,.59);
}

// The salmon house steps down from the glazed roof room to an open
// terrace above the east wing. The stair climbs parallel to Rivera.
const salmon=0xc48770, clay=0xa66854;
function salmonReturn(box,bay,w) {
  box(w/2,-.2,.09,w,9.97,1.31,salmon);
  for(const z of [4.12,7.1]) {
    for(const x of [w*.31,w*.77]) {
      bay(x,z,1.65,1.48,.85,2);
      shutter(box,x,z+.67,1.53,.8,.99);
    }
  }
  box(w/2,6.38,.78,w,.17,.87,clay);
  box(w/2,9.61,.78,w,.18,.87,clay);
}
function roundCorner(box,bay,w) {
  box(w/2,-.1,.06,w+.12,12.2,.51,salmon);
  for(const z of [4.13,7.1,10.04]) {
    bay(w/2,z,w-.32,1.52,.4,2);
    if(z<10) shutter(box,w/2,z+.3,w-.43,1.2,.56);
  }
  for(const z of [6.38,9.61,11.94]) box(w/2,z,.39,w+.48,.17,.87,clay);
}
function salmonTower(box,bay,w,sign,ground) {
  box(w/2,-.25,.16,w+.06,12.28,1.24,salmon);
  for(const z of [4.18,7.14]) {
    bay(w*.33,z,1.97,1.47,.89,2);
    shutter(box,w*.33,z+.33,1.84,1.12,1.04);
    box(w*.71,z,.86,.79,.52,.53,sand,METAL);
    box(w*.71,z+.07,1.15,.53,.38,.06,zinc,GRILLE);
  }
  bay(w*.42,10.05,3.79,1.54,.91,4);
  for(const z of [6.38,9.61,11.94]) box(w/2,z,.58,w+.12,.18,1.12,clay);
  const g=ground();
  box(w*.86,3.65,.88,.94,2.19,.12,graphite);
  for(let i=0;i<12;i++) {
    const top=g+(3.65-g)*(i+1)/12;
    box(.88+i*.29,g-.47,1.28,.3,top-g+.47,1.3,salmon);
    box(.88+i*.29,top,1.28,.33,.055,1.33,clay);
  }
  box(w-.6,g-.36,1.29,1.2,4.01-g,1.32,salmon);
  rail(box,w-.6,3.65,1.2,1.98);
  const run=.29*11, rise=(3.65-g)*11/12;
  for(const i of [0,5,11]) box(.88+i*.29,3.65-rise*(1-i/11),1.98,.05,.94,.05,zinc,METAL);
  box(.88+run/2,4.55-rise/2,1.98,Math.hypot(run,rise),.06,.065,zinc,METAL,Math.atan2(rise,run));
}
function terrace(box,bay,w) {
  box(w/2,-.15,.12,w,9.99,1.31,salmon);
  for(const z of [1.73,4.24,7.18]) {
    for(const f of [.26,.74]) bay(w*f,z,1.57,1.32,.87,2);
  }
  box(w/2,6.38,.88,w,.16,.81,clay);
  box(w/2,9.61,.88,w,.17,.81,clay);
  rail(box,w/2,9.85,.82+w*.81,.89);
}
function garage(box,bay,w,sign,ground) {
  const g=ground();
  box(w/2,-.26,.18,w,7.96,.87,0xb3afa7);
  box(w/2,4.99,.68,w,.35,.41,0x746766);
  bay(w/2,5.58,w*.69,1.34,.73,4);
  box(w*.51,g,.69,w*.71,4.84-g,.12,graphite,METAL);
  shutter(box,w*.51,g+.03,w*.68,4.66-g,.81);
  box(w/2,4.68,1.05,w,.24,1.76,0x62443d,METAL);
}
function stopHouse(box,bay,w) {
  box(w/2,-.38,.07,w,6.65,.39,0xc8c4b7);
  bay(w*.47,3.5,3.88,1.79,.35,3);
  bay(w*.47,.79,4.18,1.93,.35,4);
  grille(box,w*.47,.77,4.34,2,.54);
}

// The far end of mesh 597 faces Asamblea and Pasaje 11 de Agosto.
// Keep the stepped gable above the two tall glazed levels.
function hall(box,bay,w,count,depth) {
  box(w/2,-.4,0,w,3.04,depth*2,ivory);
  box(w/2,2.64,0,w,10.9,depth*2,0xab5842,BRICK);
  box(w/2,2.61,depth,w,.14,.24,0x99442b,BRICK);
  const pitch=w/count;
  for(let j=0;j<count;j++) {
    const x=pitch*(j+.5), width=pitch*.61;
    box(x,3.09,depth+.03,width+.31,9.07,.15,graphite,METAL);
    for(let i=0;i<2;i++) {
      const z=3.2+i*5.03;
      bay(x,z,width,3.79,depth+.14,2);
      if(i || j%3===0) shutter(box,x,z+2.15,width-.1,1.59,depth+.27);
      box(x,z+.08,depth+.34,width,.93,.05,graphite,RAIL);
    }
    box(x,7.05,depth+.14,width,1.11,.14,sand);
  }
}
function assemblyHall(box,bay,w) {
  hall(box,bay,w,8,.23);
  for(let i=0;i<13;i++) bay(w*(i+.5)/13,1.04,1.66,.87,.32,2);
}
function passage(box,bay,w) {
  // Surveyed sawtooth reaches 1.4 m beyond the chord near s=190.
  // Recess the stepped masonry above the lintel toward the roof ridge.
  hall(box,bay,w,4,1.54);
  for(const [i,h] of [0,.86,1.93,2.92,3.95,4.38,3.52,2.62,1.67,.74].entries()) {
    if(!h) continue;
    box(w*(i+.5)/10,13.54,0,w/10,h,2.96,0xab5842,BRICK);
  }
}
