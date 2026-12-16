// Rivera at Velazco. Each row can independently fall back to the city mesh.
// Signage and openings from Mapillary 1379657237250733 and 1577698860336738.
import { METAL, PLASTER, RAIL, SHUTTER } from './exterior.js';

const steel=0x737577, graphite=0x333637, enamel=0x9e2826, chalk=0xdbd8ce;
export const raceFronts=[
  [438,55.08,369.21,52.93,383.47,4.55,rivera,1,4.62],
  [438,53.14,366.55,41.70,364.96,4.55,velazco,-1,4.61],
  [438,53.14,366.55,55.08,369.21,4.55,corner,1,4.55],
  [438,48.42,371.12,46.28,382.43,8.53,upper,1,9.04],
  [438,48.42,371.12,41.05,369.63,8.53,upper,-1,8.59],
];

function fascia(box,sign,w,color) {
  box(w/2,3.12,.22,w+.12,1.42,.52,color,METAL);
  box(w/2,3.05,.24,w+.12,.07,.55,graphite,METAL);
  // One atlas strip per plane instead of individual ceramic squares.
  sign('damero',4.32,.494,'#dedcd3','#262527',w/2,w,.24);
  box(w/2,4.54,.12,w,.42,.047,graphite,RAIL);
}

function showroom(box,bay,ground,u,width) {
  const z=ground(u)+.14;
  box(u,z-.55,.1,width+.13,.64,.26,graphite,METAL);
  box(u,z+.09,.16,width+.08,.065,.22,enamel,METAL);
  bay(u,z+.16,width,2.93-z,.09,Math.ceil(width/1.6),0x455056,true);
  box(u,z+.16,.28,width,2.93-z,.025,steel,RAIL);
}

function rivera(box,bay,w,sign,ground) {
  fascia(box,sign,w,steel);
  showroom(box,bay,ground,3.72,7.16);
  sign('Indian',3.69,.506,'#767678','#982d27',3.75,3.7,.91);
  box(8.52,ground(8.52),.17,1.96,3.09-ground(8.52),.17,0xc2beb5,SHUTTER);
  const width=w-9.97,u=w-width/2-.18;
  showroom(box,bay,ground,u,width);
  for(const edge of [-1,1]) box(u+edge*width/2,ground(u),.29,.14,3.2-ground(u),.15,0xe46318,METAL);
  sign('KTM',3.64,.51,'#e16a21','#1d1b1c',u,width+.14,1.08);
}

function velazco(box,bay,w,sign,ground) {
  fascia(box,sign,w,chalk);
  for(const u of [w*.25,w*.75]) showroom(box,bay,ground,u,w/2-.36);
  sign('HONDA',3.65,.51,'#aa191e','#f3ede7',w*.76,w*.48,.96);
  sign('Indian',3.68,.51,'#dad7cd','#952723',w*.25,3.65,.86);
}

function corner(box,bay,w,sign,ground) {
  fascia(box,sign,w,steel);
  showroom(box,bay,ground,w/2,w-.28);
  sign('CAFÉ RACE',4.24,.54,'#747576','#e5dbca',w/2,2.48,1.19);
  sign('Indian',3.43,.52,'#767678','#982d27',w/2,2.28,.55);
}

function upper(box,bay,w) {
  box(w/2,4.49,.05,w,4.01,.14,chalk,PLASTER);
  box(w/2,8.48,.12,w,.14,.3,0x894940,METAL);
  for(const u of [.28*w,.72*w]) {
    box(u,4.84,.14,1.47,2.65,.09,graphite,METAL);
    box(u,4.9,.2,1.32,2.52,.08,0xa6a6a2,SHUTTER);
    box(u,4.8,.23,1.56,.1,.31,chalk);
  }
}

export function turquoise(box,bay,w,sign,ground) {
  const z=ground();
  box(w/2,z-.52,.07,w,4.22,.18,0x549f98,PLASTER);
  for(const u of [w/6,w/2,w*5/6]) {
    box(u,z+.04,.21,w/3-.27,2.68,.14,0xd1cec5,SHUTTER);
    box(u,z+2.7,.28,w/3-.17,.2,.26,0x868880,METAL);
  }
  box(w/2,z+3.7,.07,w,7.82-z-3.7,.2,0xbcb8ab,PLASTER);
  box(w/2,z+3.55,.45,w,.23,1.06,chalk);
  bay(w/2,z+3.81,w*.68,2.32,.21,3);
  box(w/2,z+3.78,.93,w,1.03,.05,graphite,RAIL);
}
