// East side of Solano. Referenced to the Verdi origin in solano.js.
// Increasing u runs uphill (left in the lateral Mapillary sequence).
import { PLASTER, BRICK, METAL, SLIP_TILE, STONE, SHUTTER, GRILLE, RAIL } from './exterior.js';

const cream=0xd2c3aa, iron=0x393736, white=0xdcd7cd;
export const southFronts = [
  [1058,-41.84,13.5,-33.65,13.45,6.82,greyPair,1,6.48],
  [1054,-51.28,13.78,-42.64,13.61,12.1,brickCourtyard,1,9.04],
  [1052,-59.37,14.12,-51.28,14.29,11.81,verticalGlass,1,11.76],
  [1217,-117.01,14.52,-108.28,14.44,10.25,loggias,1,10.28],
  [1215,-125.40,14.35,-117.04,14.09,9.82,stoneFlats,1,9.83],
  [1213,-135.44,14.46,-125.40,14.66,11.86,stripes,1,11.82],
  [1211,-141.35,14.46,-135.44,14.39,7.67,peachHouse,1,7.66],
];

// IM access points are retained in the source. Suppress only the default
// door or awning at the rebuilt opening when its two wall anchors match.
const access = new Map([
  [1058,[-38.31,13.4]], [1054,[-48.03,13.9]], [1052,[-55.51,14.2]],
  [1217,[-112.62,14.4]], [1215,[-121.31,14.0]], [1213,[-130.72,14.5]],
]);
export function replacesSouthDetail(ids,s,t) {
  if (ids.includes(1052) && Math.hypot(s+55.3,t-13.6)<.18) return true;
  for (const [id,[a,b]] of access)
    if (Math.hypot(s-a,t-b)<.22 && ids.includes(id)) return true;
  return false;
}

// Front yards fall towards the coast. Step the masonry base rather than
// letting a horizontal fence float at the downhill end.
function yard(box,threshold,start,end,depth,stone) {
  const n=Math.ceil((end-start)/2.5), w=(end-start)/n;
  for(let i=0;i<n;i++) {
    const x=start+w*(i+.5), z=threshold(x,depth);
    if(stone) box(x,z-.39,depth,w+.01,.94,.23,0x947a67,STONE);
    box(x,z+(stone ? .55:-.19),depth,w,stone?1.22:1.96,.08,iron,GRILLE);
    box(x-w/2,z-.28,depth,.065,2.1,.09,iron,METAL);
  }
  box(end,threshold(end,depth)-.28,depth,.065,2.1,.09,iron,METAL);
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

// 152436433518996. Vertical rectangular cladding extends to the parapet between rendered neighbours.
function stoneFlats(box,bay,w,sign,ground) {
  box(w/2,-.3,.29,w,10.15,.76,0x827779,SLIP_TILE);
  for(const x of [w*.27,w*.73]) {
    for(const z of [4.39,7.48]) {
      bay(x,z,1.88,1.47,.74,2);
      // Recessed returns and pale heads in the vertical tile face.
      for (const side of [-1,1]) box(x+side*.97,z-.06,.78,.075,1.58,.24,0x908682,PLASTER);
      box(x,z+1.44,.84,2.02,.11,.28,white,PLASTER);
      box(x,z-.095,.84,2.02,.08,.34,0x999086,STONE);
    }
    const z=ground(x);
    bay(x,z+.55,1.8,2,.74,2);
  }
  box(w*.27,4.98,.88,1.77,.84,.07,white,SHUTTER);
  box(w*.73,7.64,.88,.85,1.24,.07,cream,SHUTTER);
  const g=ground();
  bay(w/2,g,1.26,2.52,.75,1);
  box(w/2-.47,g+.87,.894,.036,.59,.072,iron,METAL);
  box(w/2,g-.1,.88,1.39,.12,.58,0x918b85,STONE);
  yard(box,ground,0,w*.41,5.16,true);
  yard(box,ground,w*.41,w*.59,5.16,false);
  yard(box,ground,w*.59,w,5.16,true);
}

function stripes(box,bay,w,sign,ground) {
  box(w/2,-.27,.11,w,12.13,.49,cream);
  for(let i=0;i<3;i++) {
    const z=3.1+i*2.88;
    box(w/2,z,.39,w,.63,.14,0x908679,PLASTER);
    box(w/2,z-.053,.44,w,.053,.27,0x847966,PLASTER);
    for(const x of [w*.49,w*.83]) {
      bay(x,z+.9,2,1.44,.54,2);
      box(x,z+2.33,.63,2.1,.099,.28,cream,PLASTER);
      for (const side of [-1,1]) box(x+side*1.035,z+.84,.51,.071,1.56,.39,cream,PLASTER);
    }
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
  gateRoof(box,5,ground(5,5.42)+2.05,5.42);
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
  gateRoof(box,w-1,ground(w-1,5.28)+2.04,5.28);
}

// North of Mahoma. The paired windows and long rendered belt continue
// towards the grey block on 1047. Retain the municipal fence line.
function greyPair(box,bay,w) {
  box(w/2,-.1,.18,w,6.97,.66,0x918b81);
  for(const x of [w*.25,w*.75]) {
    bay(x,4.54,2.01,1.46,.59,2);
    bay(x,1.64,2.21,1.98,.59,3);
    box(x,1.55,.78,2.29,2.07,.09,iron,GRILLE);
    box(x,3.01,.75,2.12,.6,.06,cream,SHUTTER);
  }
  bay(w/2,1.11,1.13,2.46,.6,1);
  box(w/2,3.62,.63,w,.26,.41,0xb4a990);
  box(w/2,6.66,.48,w,.17,.34,iron);
}

function brickCourtyard(box,bay,w,sign,ground) {
  const red=0x773d31;
  // The high return belongs to the stairwell, not the whole frontage.
  box(w/2,-.1,.24,w,6.43,.82,red,BRICK);
  box(w-1.52,5.99,.26,3.05,3.07,.89,red,BRICK);
  box(.31,.12,.36,.62,12.01,.63,red,BRICK);
  bay(w-1.6,6.67,1.12,1.85,.86,1);
  bay(w-2.27,4.09,2.45,1.64,.86,3);
  bay(2.69,3.79,3.21,2.05,.87,3);
  bay(2.38,1.18,3.21,2.36,.87,2);
  box(w-2.23,1.19,.94,3.08,2.48,.15,0x4a3028,SHUTTER);
  box(2.71,5.99,1.22,4.3,.21,1.22,iron);
  for(const x of [1,2.7,4.4]) box(x,6.12,1.64,.055,1.16,.07,iron,METAL);
  box(2.7,7.22,1.64,3.49,.07,.07,iron,METAL);
  yard(box,ground,0,3.36,5.03,false);
  yard(box,ground,3.36,5.15,5.03,false);
  yard(box,ground,5.15,w,5.03,true);
  gateRoof(box,4.26,ground(4.26,5.03)+2.08,5.03);
}

// Vertical glazed stacks either side of the ochre central panel.
function verticalGlass(box,bay,w) {
  box(w/2,-.1,.13,w,11.93,.52,0xb4a182);
  box(w/2,.04,.45,w,2.89,.16,0x5a4840);
  for(const x of [w*.27,w*.73]) box(x,.23,.61,3.21,2.46,.13,iron,SHUTTER);
  for(let level=0;level<3;level++) {
    const z=3+level*2.92;
    bay(w/2,z+.72,2.69,1.57,.53,2);
    for(const x of [1.26,w-1.26]) {
      bay(x,z+.13,2.26,2.68,.65,3);
      box(x,z+.87,.79,2.28,.05,.08,iron,METAL);
      box(x,z+.05,.94,2.28,.97,.06,iron,GRILLE);
    }
    box(w/2,z,.56,w,.14,1.06,0x958879);
  }
  box(w/2,11.68,.43,w,.18,.88,cream);
}
