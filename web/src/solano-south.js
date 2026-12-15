// East side of Solano. Referenced to the Verdi origin in solano.js.
// Increasing u runs uphill (left in the lateral Mapillary sequence).
import { BRICK, METAL, STONE, SHUTTER, GRILLE, RAIL } from './exterior.js';

const cream=0xd2c3aa, iron=0x393736, white=0xdcd7cd;
export const southFronts = [
  [1217,-117.01,14.52,-108.28,14.44,10.25,loggias,1,10.28],
  [1215,-125.40,14.35,-117.04,14.09,9.82,stoneFlats,1,9.83],
  [1213,-135.44,14.46,-125.40,14.66,11.86,stripes,1,11.82],
  [1211,-141.35,14.46,-135.44,14.39,7.67,peachHouse,1,7.66],
];

// IM access points are retained in the source. Suppress only the default
// door or awning at the rebuilt opening when its two wall anchors match.
const access = new Map([
  [1217,[-112.62,14.4]], [1215,[-121.31,14.0]], [1213,[-130.72,14.5]],
]);
export function replacesSouthDetail(ids,s,t) {
  for (const [id,[a,b]] of access)
    if (Math.hypot(s-a,t-b)<.22 && ids.includes(id)) return true;
  return false;
}

// Front yards fall towards the coast. Step the masonry base rather than
// letting a horizontal fence float at the downhill end.
function yard(box,threshold,start,end,depth,stone) {
  const n=Math.ceil((end-start)/2.5), w=(end-start)/n;
  for(let i=0;i<n;i++) {
    const x=start+w*(i+.5), z=threshold(x)-.18;
    if(stone) box(x,z-.39,depth,w+.01,.94,.23,0x947a67,STONE);
    box(x,z+(stone ? .55:-.19),depth,w,stone?1.22:1.96,.08,iron,GRILLE);
    box(x-w/2,z-.28,depth,.065,2.1,.09,iron,METAL);
  }
  box(end,threshold(end)-.46,depth,.065,2.1,.09,iron,METAL);
}

// 773686743516258 / 152436433518996. Three deep bays, closed above,
// barred at the intermediate level. The right end has a brick spandrel.
function loggias(box,bay,w,sign,ground) {
  box(w/2,-.25,.09,w,10.53,.42,0x69534a);
  const step=w/3;
  for(let i=0;i<3;i++) {
    const x=(i+.5)*step;
    const g=ground(x);
    bay(x,g+.04,step-.32,3.65-g,.39,2);
    bay(x,4.05,step-.28,2.5,.38,3);
    box(x,4.02,1.04,step-.18,2.6,.055,iron,GRILLE);
    box(x,4.05,1.08,step-.17,.86,.055,cream,RAIL);
    bay(x,7.13,step-.24,2.49,.84,3);
    box(x,8.98,.95,step-.24,.054,.1,white);
    if(!i) box(x,7.07,.97,step-.22,.73,.09,0x854934,BRICK);
    else box(x,7.06,1.19,step-.18,.83,.06,iron,GRILLE);
  }
  for(let i=0;i<=3;i++) box(i*step,-.1,.74,.19,10.32,.82,cream);
  for(const z of [3.71,6.65,9.74]) box(w/2,z,.66,w,.34,1.14,cream);
  yard(box,ground,0,3,5.37,true);
  yard(box,ground,3,6.2,5.37,false);
  yard(box,ground,6.2,w,5.37,true);
}

// 152436433518996. Stone extends to the parapet between rendered neighbours.
function stoneFlats(box,bay,w,sign,ground) {
  box(w/2,-.3,.29,w,10.15,.76,0x998783,STONE);
  for(const x of [w*.27,w*.73]) {
    for(const z of [4.39,7.48]) {
      bay(x,z,1.88,1.47,.74,2);
      box(x,z+1.44,.82,1.99,.1,.18,white);
    }
    const z=ground(x);
    bay(x,z+.55,1.8,2,.74,2);
  }
  box(w*.27,4.98,.88,1.77,.84,.07,white,SHUTTER);
  box(w*.73,7.64,.88,.85,1.24,.07,cream,SHUTTER);
  const g=ground();
  bay(w/2,g,1.26,2.52,.75,1);
  yard(box,ground,0,w*.41,5.16,true);
  yard(box,ground,w*.41,w*.59,5.16,false);
  yard(box,ground,w*.59,w,5.16,true);
}

function stripes(box,bay,w,sign,ground) {
  box(w/2,-.27,.11,w,12.13,.49,cream);
  for(let i=0;i<3;i++) {
    const z=3.1+i*2.88;
    box(w/2,z,.39,w,.63,.14,0x908679);
    for(const x of [w*.49,w*.83]) bay(x,z+.9,2,1.44,.54,2);
    bay(w*.162,z+.66,2.92,2.22,.58,3);
    box(w*.162,z+1.4,.73,2.89,.045,.07,white);
  }
  const g=ground();
  box(w/2,-.2,.46,w,3.26,.23,0x716960);
  for(const x of [1.7,w-1.8]) bay(x,g+.51,2.54,1.62,.66,3);
  bay(w/2,g,1.74,2.94-g,.66,2);
  for(const x of [3.76,6.27]) box(x,-.1,.97,.26,3.17,1.38,cream);
  yard(box,ground,0,3.7,5.42,true);
  yard(box,ground,3.7,w,5.42,false);
  gateRoof(box,5,ground()+2.05,5.42);
}

function gateRoof(box,x,z,d) {
  for(const side of [-1,1]) {
    box(x+side*.83,z-2.45,d,.1,2.49,.11,iron,METAL);
    box(x+side*.46,z+.21,d,1.13,.085,1.16,0x77796c,METAL,-side*.48);
  }
}

function peachHouse(box,bay,w,sign,ground) {
  box(w/2,-.25,.11,w,7.93,.54,0xd5a18b);
  bay(w/2,4.15,3.05,2.31,.51,3);
  box(w/2,3.93,1.02,4.46,.18,1.78,0x714439);
  box(w/2,4.11,1.86,4.38,.87,.07,iron,GRILLE);
  box(w/2,7.41,.64,w+.14,.18,1.47,0x86534a);
  const g=ground();
  box(w/2,g,.54,w-.75,3.55-g,.17,0x6d4a3d,SHUTTER);
  yard(box,ground,0,w,5.28,false);
  gateRoof(box,w-1,ground(w-1)+2.04,5.28);
}
