// Solano, north of Farmashop. Mapillary 1174700467364616 (2025) and
// 1303859088353561 (2026). Coordinates in the same street frame as solano.js.
import { METAL, PLASTER, railingGlass } from './exterior.js';

export function moreAccess(city,point,station) {
  if (city.moreAccess) return city.moreAccess;
  const a=city.arrays, pos=a.sidewalk_pos;
  const edge=new Map();
  for(let i=0;i<pos.length;i+=3) {
    const [s,t]=station(pos[i],pos[i+1]);
    if(s>143 && s<175.5 && Math.abs(t+9.72)<.09) edge.set(s,i/3);
  }
  const stations=[...edge.keys()].sort((a,b)=>a-b);
  if(!stations.length || stations[0]>144 || stations.at(-1)<173 ||
      stations.some((s,i)=>i && s-stations[i-1]>2.1)) return null;

  // The inclined roof fragment follows the outline of the low frontage.
  // Omit only complete triangles contained in this volume, in the renderer.
  // The upper tower, raw city arrays and collision grid stay intact.
  function fragments(vertices,ids,index) {
    const omitted=new Set();
    function inside(i) {
      if(ids[i]!==864 || vertices[3*i+2]>14.8) return false;
      const [s,t]=station(vertices[3*i],vertices[3*i+1]);
      return s>151 && s<172 && t> -15.7 && t< -10.6;
    }
    for(let i=0;i<(index?.length ?? ids.length);i+=3) {
      if(inside(index ? index[i] : i) && inside(index ? index[i+1] : i+1)
         && inside(index ? index[i+2] : i+2)) omitted.add(i);
    }
    return omitted;
  }
  const roofs=fragments(a.roof_pos,a.roof_bld,a.roof_idx);
  const walls=fragments(a.wall_pos,a.wall_bld);
  if(!roofs.size || !walls.size) return null;

  // Extend the paved strip towards the tower, sharing the IM edge exactly.
  const vertices=Array.from(pos), faces=Array.from(a.sidewalk_idx);
  const covered=city.coveredPavement ??= new Set();
  let previous;
  for(const s of stations) {
    const i=edge.get(s), j=vertices.length/3;
    vertices.push(...point(s,s<160 ? -14 : -16),pos[3*i+2]+.045);
    covered.add(j);
    if(previous) {
      const [l,r]=previous;
      faces.push(l,i,r,i,j,r);
    }
    previous=[i,j];
  }
  a.sidewalk_pos=Float32Array.from(vertices);
  a.sidewalk_idx=Uint32Array.from(faces);
  return city.moreAccess={roofs,walls,stations};
}

// Opening widths, handrails and the fall towards the north are estimates.
// The finished landing is at 13.98 m, the sidewalk drops to 13.16 m.
export function devoto(box,bay,w,sign) {
  const trim=0x34383b, inox=0xb9bfbe;
  box(w/2,-1.6,-.65,w,5.55,1.25,trim);
  box(w/2,3.47,.34,w+.12,.46,1.22,trim);
  for(let i=0;i<3;i++) {
    const x=(i+.5)*w/3;
    bay(x,.03,w/3-.18,3.39,.13,4,0xe1dfcd,true);
    box(x,2.23,.26,w/3,.06,.08,trim,METAL);
    box(x,2.98,.26,w/3,.05,.08,trim,METAL);
  }
  for(const u of [.16,w/3,2*w/3,w-.16])
    box(u,-1,.52,.38,4.48,.5,0xb7b2a7,PLASTER);
  box(6.4,2.57,.73,4.85,.73,.19,0x262b2b);
  sign('Devoto express',2.93,.84,'#262b2b','#33a0dc',6.4,4.79,.7);
  // Vertical pulls on the paired entrance leaves.
  for(const x of [w/6-.11,w/6+.11]) box(x,.78,.28,.038,.76,.09,inox,METAL);
  // Ramp behind the planting strip. Each post starts on the sloped deck.
  const landing=4.2, run=w-landing, fall=.82, pitch=-Math.atan2(fall,run);
  box(landing/2,-1.05,.83,landing,1.05,1.66,0x6d6c68);
  box(landing+run/2,-fall/2-.94,.83,Math.hypot(run,fall),.78,1.66,0x706d69,PLASTER,pitch);
  box(landing+run/2,-fall/2-.19,.83,Math.hypot(run,fall),.19,1.66,0xbab5ad,PLASTER,pitch);
  for(const h of [.56,.94]) {
    box(landing/2,h,1.6,landing,.045,.053,inox,METAL);
    box(landing+run/2,h-fall/2,1.6,Math.hypot(run,fall),.045,.053,inox,METAL,pitch);
  }
  for(let i=0;i<=12;i++) {
    const u=w*i/12;
    box(u,-Math.max(0,u-landing)*fall/run,1.6,.045,.98,.05,inox,METAL);
  }
}

// North recess at the lower wing. The 2025 oblique view 4048384878738089
// shows a dark return, a raised planter and a glass balustrade over it.
export function northReturn(box,bay,w) {
  const charcoal=0x434446, trim=0xb2b0a7;
  box(w/2,-.56,.15,w,6.04,.6,charcoal,PLASTER);
  box(w/2,4.21,.62,w,.41,.96,charcoal,PLASTER);
  box(w/2,4.62,1.03,w,.89,.1,railingGlass);
  box(w/2,5.5,1.04,w,.06,.11,trim,METAL);
  for(const x of [.18,w-.18]) box(x,-.4,.69,.36,6.19,1.42,trim,PLASTER);
  box(3.63,-.2,.47,6.34,2.53,.13,0x1c2022);
  box(3.63,2.31,.82,6.35,.37,1.08,0x595656,PLASTER);
  box(6.62,-.24,.85,.47,2.62,1.08,0x595656,PLASTER);
  box(w-2.4,-.44,1.2,4.41,.86,1.42,charcoal,PLASTER);
}
