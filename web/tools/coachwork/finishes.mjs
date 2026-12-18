import * as T from 'three';
import {mix,steps,vec,PI,sin,cos,dark,seal,chrome,satin} from './mesh.mjs';

export function fascia(shop,type,face) {
  const {hero}=shop, suv=type==='suv', sedan=type==='sedan';
  const pickup=type==='pickup', van=type==='van', wagon=type==='wagon';
  for(const s of [-1,1]) {
    const nose=s>0;
    // Outline a trapezoid on the actual bumper, including the return on
    // the quarter panel. Each layer follows the same crown as the skin.
    function panel(key,color,x0,x1,y0,y1,depth,lean=0,sweep=0,n=hero?24:8,m=2) {
      shop.patch(key,color,n,m,[s,0,0],(u,v)=>
        face(s,mix(x0,x1,u)*(1+lean*(v-.5)),mix(y0,y1,v)+u*sweep,depth));
    }
    panel('body',dark,-1,1,.002,(suv||pickup)?.212:.134,.015,0,0,hero?44:18,5);
    panel('body',satin,-.55,.55,.028,.064,.024,.068);
    if(nose) {
      const grille=(y0,y1,bottom,top,count)=>{
        const lean=2*(top-bottom)/(bottom+top),extent=(top+bottom)/2;
        panel('body',suv?0x3e4144:chrome,-extent,extent,y0,y1,.013,lean,0,hero?26:12,5);
        panel('body',seal,-extent+.018,extent-.018,y0+.016,y1-.016,.018,lean,0,hero?26:12,5);
        for(let j=0;j<count;j++){
          const v=(j+.5)/count,y=mix(y0+.025,y1-.034,v),reach=mix(bottom,top,v)-.026;
          panel('body',j===count-1?chrome:0x42464c,-reach,reach,y,y+.014,.024,0,0,hero?16:6,1);
        }
      };
      if(pickup) {
        grille(.257,.863,.477,.527,5);
        // Deep-slotted radiator with a satin lower guard and tow openings.
        for(let i=-4;i<=4;i++) {
          const x=i*.089;
          panel('body',0x494d50,x-.012,x+.012,.536,.826,.028,0,0,1,3);
        }
        panel('body',satin,-.634,.634,.047,.195,.029,.202);
        for(const f of [-.45,.45]) panel('body',seal,f-.07,f+.07,.089,.14,.038,0,0,3,1);
        panel('body',chrome,-.508,.508,.659,.711,.03);
        for(const f of [-.49,.49]) panel('body',chrome,f-.028,f+.028,.257,.863,.027,.098);
      } else if(van) {
        grille(.195,.531,.598,.533,hero?8:3);
        grille(.621,.748,.439,.493,2);
      } else if(wagon) {
        grille(.165,.364,.57,.52,3);
        grille(.531,.801,.315,.485,4);
      } else if(suv) grille(.19,.818,.377,.563,hero?12:5);
      else if(sedan) {
        grille(.162,.406,.58,.493,hero?5:2);
        grille(.614,.81,.347,.479,hero?4:2);
      } else {
        grille(.122,.556,.431,.587,hero?7:4);
        grille(.686,.753,.47,.5,1);
      }
    } else if(van||pickup) {
      const split=van?.705:.753;
      panel('body',seal,-split,split,.259,.27,.016);
      for(const side of [-1,1]) {
        panel('body',seal,side*split,side*(split+.016),.26,1,.016,0,0,1,hero?15:6);
      }
      if(van) {
        panel('body',dark,-.416,-.272,.47,.561,.022);
        for(const y of [.53,.894]) for(const f of [-.715,.715])
          panel('body',satin,f-.049,f+.049,y,y+.043,.024);
      } else {
        panel('body',dark,-.171,.171,.816,.887,.024);
        panel('body',satin,-.119,.119,.859,.878,.029);
        panel('body',satin,-.90,.90,.118,.176,.032);
      }
    } else {
      panel('body',seal,-.68,.68,.268,.282,.014);
      // Tailgate shut line descends beside the lamps and the licence recess.
      for(const side of [-1,1]){
        shop.tube('body',0x2c2d2c,.004,steps(hero?20:7).map(v=>
          face(-1,side*(.68+.04*v-.15*sin(v*PI)),.27+.72*v,.004)));
      }
      if(hero) {
        shop.patch('paint',0xffffff,36,6,[-1,1,0],(u,v)=>{
          const f=(2*u-1)*.92;
          return face(-1,f,.948+.04*v,.007+.036*sin(v*PI)*(1-f*f));
        });
      }
      panel('body',0x272b30,-.55,.55,.622,.672,.019);
      panel('body',chrome,-.52,.52,.64,.661,.023);
      if(hero) for(let i=-3;i<=3;i++){
        const p=face(-1,i*.052,.573,.013);
        shop.add('body',new T.BoxGeometry(.01,.018,.025).translate(p.x,p.y,p.z),chrome);
      }
    }
    for(const sign of [-1,1]){
      if(!nose&&(pickup||van)) {
        // Stacked tail lamps leave room for a full-width tailgate.
        const tail=(key,c,y,h,d)=>panel(key,c,.787*sign,.991*sign,y,y+h,d,0,0,hero?12:5,hero?8:3);
        tail('body',seal,.455,.465,.017);
        tail('body',0x7c1015,.473,.426,.021);
        tail('rear',0xf32922,.677,.171,.031);
        tail('body',0xebe7d6,.588,.064,.031);
        tail('rear',0xdc291c,.496,.07,.031);
        continue;
      }
      const lo=nose?((suv||pickup)?.536:sedan?.426:.49):sedan?.376:.455;
      const sweep=nose?.084:suv?.072:.108;
      const lobe=(key,c,l,r,y0,y1,d,n=hero?22:6,m=2)=>{
        shop.patch(key,c,n,m,[s,0,0],(u,v)=>{
          const f=mix(l,r,u),v1=mix(y0,y1,v);
          const extent=(.75+.36*sin(f*PI))*(sedan?.84:1);
          const height=(nose?.66:.70)+sweep*f-.022*sin(f*PI);
          return face(s,sign*mix(lo,1,f),height+(v1-.52)*extent*(nose?.202:.229),d);
        });
      };
      lobe('body',seal,0,1,0,1,.016);
      lobe('body',nose?0x46525c:0x750816,.038,.968,.092,.90,.022);
      const key=nose?'front':'rear';
      lobe(key,nose?0xf1faff:0xf61c19,.055,1,.65,.79,.031);
      lobe(key,nose?0xbacedd:0xcb0719,.17,.854,.165,.274,.030);
      lobe('body',nose?0xf89c34:0xe4d4b3,.805,.945,.234,.53,.033,hero?10:3,1);
      if(!hero&&(pickup||wagon||van)&&nose) {
        const p=face(1,sign*mix(lo,1,.44),.663,.03);
        shop.oval('front',0xfff2de,p,.017,.028,.048,0,8);
      }
      if(hero) {
        for(const u of [.29,.565]){
          const p=face(s,sign*mix(lo,1,u),(nose?.626:.663)+sweep*u-.022*sin(u*PI),.023);
          shop.oval('body',nose?chrome:0x9d1120,p,.013,.027,.049,0,16);
          p.x+=s*.005;
          shop.oval(key,nose?0xb4cce1:0xb30d12,p,.013,.020,.036,0,16);
        }
        lobe('body',chrome,.05,.92,.82,.861,.031);
      }
      if(nose) {
        panel('body',dark,.65*sign,.90*sign,.223,.46,.019,.012,.04,hero?14:5);
        if(hero) {
          for(const y of [.259,.393]) panel('body',0x52575e,.668*sign,.868*sign,y,y+.017,.028,0,.04,10,1);
        }
        panel('body',chrome,.683*sign,.846*sign,.316,.353,.032,0,.041,hero?12:5);
      } else {
        panel('body',0xa00609,.708*sign,.895*sign,.184,.23,.020,0,.045,hero?14:5);
        if(hero){
          const p=face(s,sign*.69,.094,.034);
          shop.oval('body',satin,p,.042,.033,.080);
          p.x-=.013;
          shop.oval('body',seal,p,.039,.025,.068);
        }
      }
    }
    const badge=face(s,0,nose?.714:pickup?.643:.754,.026);
    shop.oval('body',chrome,badge,.019,.044,.060,0,hero?22:8);
    shop.oval('body',dark,badge.add(vec(.007*s,0,0)),.016,.032,.046,0,hero?16:8);
    const p=face(s,van&&!nose?.258:0,nose?.438:.453,nose||van?.035:.021);
    shop.add('body',new T.BoxGeometry(.017,.148,.536).translate(p.x,p.y,p.z),seal);
    shop.add('plate',new T.PlaneGeometry(.511,.12).rotateY(s*PI/2).translate(p.x+s*.009,p.y,p.z));
  }
}

// One removable wheel in local coordinates. Tyre shoulders, lip and brake
// rotor are concentric so the contact patch stays at the simulation radius.
export function wheel(shop,type,r) {
  const {hero}=shop;
  const width=type==='pickup'?.117:type==='suv'?.112:.103;
  const alloy=type==='sedan'?.696:type==='hatch'?.656:type==='pickup'?.596:type==='van'?.634:.684;
  function ring(color,a,b,count=hero?80:24) {
    const out=[a[1]-b[1],0,a[0]-b[0]];
    shop.patch('wheel',color,count,1,out,(u,v)=>{
      const radius=r*mix(a[0],b[0],v);
      return vec(radius*cos(2*PI*u),radius*sin(2*PI*u),width*mix(a[1],b[1],v));
    });
  }
  const profile=hero?
    [[alloy,-.84],[.87,-.96],[.959,-.886],[.99,-.763],[1,-.58],[1,.58],[.99,.763],[.959,.886],[.88,.975],[.845,.991],[.81,.959],[alloy,.865]]:
    [[alloy,-.86],[1,-.71],[1,.73],[.916,.94],[alloy,.878]];
  for(let j=1;j<profile.length;j++) ring(0x1d1f22,profile[j-1],profile[j]);
  const rotor=(radius,z,c,n=hero?48:12)=>{
    shop.add('wheel',new T.CircleGeometry(radius*r,n).translate(0,0,width*z),c);
  };
  ring(chrome,[alloy,.865],[alloy-.047,.91]);
  ring(0x474b50,[alloy-.047,.91],[alloy-.047,.36]);
  rotor(alloy,.38,0x292a2e);
  const utility=type==='pickup'||type==='wagon';
  rotor(.532,.42,utility?0x343b41:satin);
  if(hero) {
    ring(0x969b9f,[.471,.431],[.467,.431]);
    ring(0x484c50,[.395,.431],[.388,.431]);
    rotor(.31,.466,dark);
    for(const i of steps(20).slice(1)){
      const theta=2*PI*i;
      shop.add('wheel',new T.CircleGeometry(.004,6).translate(.438*r*cos(theta),.438*r*sin(theta),width*.44),dark);
    }
  }
  if(type==='van') {
    // Pressed-steel disc with vent holes and a projecting centre cap.
    ring(0x9c9fa4,[alloy-.046,.53],[.39,.86]);
    rotor(.394,.866,0xb2b6bd);
    rotor(.215,.882,dark);
    rotor(.145,.894,satin);
    for(let i=0;i<12;i++) {
      const theta=i*PI/6;
      shop.add('wheel',new T.CircleGeometry(.016,hero?16:6)
        .translate(.487*r*cos(theta),.487*r*sin(theta),.835*width),dark);
    }
    return;
  }
  const count=type==='hatch'||type==='pickup'?6:type==='wagon'?8:5;
  for(let i=0;i<count;i++) {
    const angle=i*2*PI/count;
    for(const sign of hero?[-1,1]:[0]) {
      const point=(u,v,depth)=>{
        const rad=r*mix(.116,alloy-.028,u);
        const theta=angle+sign*(.10+.128*u)+(v-.5)*mix(hero?.45:.515,hero?.104:type==='pickup'?.274:.181,u)+u*.095;
        return vec(rad*cos(theta),rad*sin(theta),width*(.93-.25*sin(PI*u)+depth));
      };
      shop.patch('wheel',chrome,hero?6:1,1,[0,0,1],(u,v)=>point(u,v,0));
      if(hero) for(const edge of [0,1]) {
        const normal=angle+(edge?1:-1)*PI/2;
        shop.patch('wheel',0x454c55,6,1,[cos(normal),sin(normal),0],(u,v)=>point(u,edge,-.21*v));
      }
    }
    if(utility){
      shop.add('wheel',new T.CircleGeometry(.012,6).translate(.138*r*cos(angle),.138*r*sin(angle),.975*width),dark);
    }
    if(hero) shop.oval('wheel',dark,vec(.137*r*cos(angle),.137*r*sin(angle),width*.962),.008,.008,.005,0,8);
  }
  rotor(.19,.95,0x939a9e);
  rotor(.087,.965,0x282f36);
}
