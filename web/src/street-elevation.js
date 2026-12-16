import { BRICK, GRILLE, METAL, PLASTER, RAIL, SHUTTER, STONE, TIMBER } from './exterior.js';

const zinc=0x737674, dark=0x393b3c, cream=0xd6d0bd, shadow=0x292729;

// The wall follows the original roof chord, even under a pitched roof.
// Place openings below its low end, using a common datum on sloping lots.
export function streetElevation([id,plane,finish,tint,levels,trim,doors,lower,upper=[],gate]) {
  const [s,t,end,offset,h0,h1]=plane;
  function build(box,bay,w,sign,ground) {
    const bottom=Math.min(ground(.1),ground(w-.1),ground())-.38;
    const z=ground(), top=Math.min(h0,h1);
    const pitch=(top-z)/levels;
    const face=finish===BRICK ? .15 : .13;
    const edge=finish===BRICK ? 0xbeb8a9 : cream;
    // Commercial use in the export. No tenant or branding inferred.
    const corner=trim==='corner';
    const shop=corner || [904,1151].includes(id);
    const framed=trim==='frame';
    // Follow the entire chord without tilting the jambs. Extend the low
    // side into the foundation so the higher foot still reaches grade.
    const rise=h1-h0, mean=(h0+h1)/2;
    const foot=bottom-Math.abs(rise)/2;
    box(w/2,foot,0,w,mean-foot-.015,2*face,tint,finish,0,rise);
    // Extend only to the measured eave. A sloping flashing hides the
    // transition between the surveyed mesh and the rendered wall.
    if(Math.abs(h1-h0)<.5) {
      const slope=Math.atan2(h1-h0,w);
      box(w/2,(h0+h1)/2-.165,.127,Math.hypot(w,h1-h0),.13,.31,
        trim==='plain' ? tint : edge,finish,slope);
    }
    if(trim==='plinth' || framed) {
      box(w/2,bottom,.15,w,z+.53-bottom,.11,0x898379,STONE);
      box(w/2,z+.53,.2,w,.059,.13,zinc,METAL);
    }
    if(framed) {
      for(const x of [.095,w-.095]) box(x,bottom,.198,.19,top-bottom-.1,.21,edge,PLASTER);
    }
    for(let j=1;j<levels;j++) {
      const y=z+j*pitch;
      if(trim==='lintel' || framed) box(w/2,y-.13,.22,w,.17,.33,edge,PLASTER);
      else box(w/2,y-.06,.164,w,.057,.092,zinc,METAL);
    }
    function window([x,width],floor) {
      if (shop && floor===0) {
        const h=Math.min(2.67,pitch-.68);
        bay(x,z+.18,width,h,.228,Math.ceil(width/1.32));
        box(x,z+.18+h*.76,.3,width,.058,.084,dark,METAL);
        return;
      }
      // Keep the full-width glass and spandrel rhythm of the Verdi tower.
      if(trim==='ribbon') {
        const y=z+floor*pitch+(floor ? .22 : .15);
        const h=pitch-(floor ? .51 : .45);
        bay(x,y,width,h,.203,Math.ceil(width/1.42));
        if(floor) {
          box(x,y,.34,width,.89,.046,0x768486,METAL);
          box(x,y+.89,.36,width,.047,.072,zinc,METAL);
        }
        return;
      }
      const tall=floor>0 && framed;
      const sill=tall ? .28 : Math.min(.95,pitch*.32);
      const y=z+floor*pitch+sill;
      const height=Math.min(tall ? 2.25 : 1.81,pitch-sill-.42);
      bay(x,y,width,height,.203,width>3.7 ? 4 : width>2.35 ? 3 : width>1 ? 2 : 1);
      if(trim==='lintel' || trim==='hood') {
        const depth=trim==='hood' && !floor ? .59 : .26;
        box(x,y+height,.15+depth/2,width+.19,.105,depth,edge,PLASTER);
      }
      if(tall) {
        box(x,y-.13,.37,width+.16,.11,.6,edge,PLASTER);
        box(x,y,.63,width,.86,.05,dark,RAIL);
        box(x,y+.86,.63,width,.045,.079,zinc,METAL);
      } else {
        const roll=height*(trim==='plain' ? .16 : trim==='plinth' ? .41 : .25);
        box(x,y+height-roll,.34,width-.086,roll,.057,0xc3c1b6,SHUTTER);
        // Folded bottom slat casts a short reveal on the glass.
        box(x,y+height-roll-.029,.348,width-.086,.035,.075,0x807e74,METAL);
        if(!floor && (trim==='plinth' || trim==='lintel'))
          box(x,y,.414,width,height,.04,dark,GRILLE);
      }
    }
    // Mahoma at Solano. Historical side elevation (Mapillary 1666864650168513).
    // Keep the current LiDAR roof and avoid assuming the old tenant remains.
    if(corner) {
      const red=0x873e32;
      const deck=z+pitch;
      const span=Math.min(7.55,w);
      const centre=span/2;
      box(centre,deck-.18,.6,span,.16,1.15,red,PLASTER);
      box(centre,deck,1.13,span-.05,.88,.048,dark,GRILLE);
      box(centre,deck+.88,1.13,span-.02,.061,.084,red,METAL);
      for(const x of [.1,...lower.slice(1).map(([x,width])=>x-width/2-.14).filter(x=>x<span-.3),span-.1]) box(x,z-.25,.93,.11,pitch+.13,.11,dark,METAL);
      for(const [x,width] of lower) {
        box(x,deck-.35,.92,width+.21,.09,1.54,red,METAL);
        box(x,deck-.55,1.65,width+.21,.21,.055,red,PLASTER);
      }
    } else if(shop) box(w/2,z+Math.min(2.9,pitch-.46),.29,w,.25,.48,zinc,METAL);
    for(const opening of lower) window(opening,0);
    for(let j=1;j<levels;j++) for(const opening of upper) window(opening,j);
    if(gate) {
      const [x,width]=gate, g=ground(x);
      const height=Math.min(2.46,z+pitch-g-.18);
      box(x,g-.13,.25,width,height+.13,.18,shadow);
      box(x,g,.373,width-.13,height-.1,.094,zinc,SHUTTER);
      // Metal guides and bottom seal stay within the surveyed opening.
      for(const side of [-1,1]) box(x+side*(width/2-.044),g-.04,.41,.082,height+.04,.12,dark,METAL);
      box(x,g,.426,width-.15,.088,.05,dark,METAL);
      box(x,g+height,.32,width+.15,.11,.5,edge,PLASTER);
    }
    for(const x of doors) {
      // At combined entries a street number may project onto the gate.
      if(gate && Math.abs(gate[0]-x)<gate[1]/2) continue;
      const g=ground(x), h=Math.min(2.35,z+pitch-g-.19);
      const timber=!shop && levels<=2 && trim!=='plain';
      box(x,g-.16,.22,1.11,h+.16,.23,shadow);
      box(x,g,.346,.953,h-.079,.084,timber ? 0x77523f : dark,timber ? TIMBER : METAL);
      if(!timber) bay(x,g+.34,.78,h-.53,.41,1);
      for(const side of [-1,1]) box(x+side*.496,g,.361,.054,h,.14,dark,METAL);
      box(x,g+h-.056,.358,1.03,.064,.13,dark,METAL);
      if(timber) {
        box(x,g+h-.29,.397,.86,.044,.04,0x573d30,TIMBER);
        box(x,g+.026,.397,.86,.112,.027,0x716b60,METAL);
      }
      const grip=timber ? .405 : .535;
      for(const y of [.92,1.17]) box(x+.316,g+y,grip,.039,.04,.104,dark,METAL);
      box(x+.316,g+.89,grip+.055,.037,.34,.041,0xb4b3ad,METAL);
      box(x,g-.12,.366,1.21,.15,.51,0x968f81,STONE);
      if(trim==='hood') box(x,g+h,.45,1.33,.11,.84,edge,PLASTER);
    }
  }
  return [id,s,t,end,offset,h0,build,1,h1];
}
