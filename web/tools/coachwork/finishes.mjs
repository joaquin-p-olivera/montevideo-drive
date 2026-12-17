import * as T from 'three';
import {mix,steps,vec,PI,sin,cos,dark,seal,chrome,satin} from './mesh.mjs';

export function fascia(shop,type,face) {
  const {hero}=shop, suv=type==='suv', sedan=type==='sedan';
  for(const s of [-1,1]) {
    const nose=s>0;
    // Outline a trapezoid on the actual bumper, including the return on
    // the quarter panel. Each layer follows the same crown as the skin.
    function panel(key,color,x0,x1,y0,y1,depth,lean=0,sweep=0,n=hero?24:8,m=2) {
      shop.patch(key,color,n,m,[s,0,0],(u,v)=>
        face(s,mix(x0,x1,u)*(1+lean*(v-.5)),mix(y0,y1,v)+u*sweep,depth));
    }
    panel('body',dark,-.96,.96,.002,suv?.212:.134,.018,0,0,hero?44:14);
    panel('body',satin,-.55,.55,.028,.064,.024,.068);
    if(nose) {
      panel('body',0x333638,-.51,.51,.20,.803,.012,.29);
      panel('body',seal,-.49,.49,.224,.783,.018,.29);
      const count=hero?10:4;
      for(let j=0;j<count;j++){
        const v=(j+.5)/count,y=.231+.53*v,extent=.48*(1+.29*(v-.5));
        panel('body',j===count-1?chrome:0x373b42,-extent,extent,y,y+.019,.023,0,0,hero?14:4,1);
      }
    } else {
      panel('body',seal,-.68,.68,.268,.282,.016);
      panel('body',0x272b30,-.55,.55,.622,.672,.019);
      panel('body',chrome,-.52,.52,.64,.661,.023);
      if(hero) for(let i=-3;i<=3;i++){
        const p=face(-1,i*.052,.573,.013);
        shop.add('body',new T.BoxGeometry(.01,.018,.025).translate(p.x,p.y,p.z),chrome);
      }
    }
    for(const sign of [-1,1]){
      const lo=nose?.51:sedan?.40:.48;
      const sweep=nose?.083:suv?.051:.103;
      const lobe=(key,c,l,r,y0,y1,d,n=hero?22:6,m=2)=>{
        shop.patch(key,c,n,m,[s,0,0],(u,v)=>{
          const f=mix(l,r,u),v1=mix(y0,y1,v);
          const extent=1-.20*f**3;
          return face(s,sign*mix(lo,.992,f),.744+sweep*f+(v1-.52)*extent*(nose?.202:.229),d);
        });
      };
      lobe('body',seal,0,1,0,1,.016);
      lobe('body',nose?0x46525c:0x750816,.038,.968,.092,.90,.022);
      const key=nose?'front':'rear';
      lobe(key,nose?0xf1faff:0xf61c19,.055,.94,.65,.79,.031);
      lobe(key,nose?0xbacedd:0xcb0719,.17,.854,.165,.274,.030);
      lobe('body',nose?0xf89c34:0xe4d4b3,.805,.945,.234,.53,.033,hero?10:3,1);
      if(hero) {
        for(const u of [.29,.565]){
          const p=face(s,sign*mix(lo,.992,u),.721+sweep*u,.027);
          shop.oval('body',chrome,p,.021,.034,.055,0,16);
          p.x+=s*.009;
          shop.oval(key,nose?0xb4cce1:0xb30d12,p,.021,.028,.039,0,16);
        }
        lobe('body',chrome,.05,.92,.82,.861,.031);
      }
      if(nose) {
        panel('body',dark,.65*sign,.90*sign,.223,.46,.019,.012,.04,hero?14:5);
        panel('body',chrome,.683*sign,.846*sign,.316,.353,.032,0,.041,hero?12:5);
      } else {
        panel('body',0xa00609,.708*sign,.895*sign,.17,.21,.026,0,.045,hero?14:5);
        if(hero){
          const p=face(s,sign*.69,.094,.034);
          shop.oval('body',satin,p,.042,.033,.080);
          p.x-=.013;
          shop.oval('body',seal,p,.039,.025,.068);
        }
      }
    }
    const badge=face(s,0,nose?.668:.754,.026);
    shop.oval('body',chrome,badge,.019,.044,.060,0,hero?22:8);
    shop.oval('body',dark,badge.add(vec(.007*s,0,0)),.016,.032,.046,0,hero?16:8);
    const p=face(s,0,nose?.414:.453,.037);
    shop.add('body',new T.BoxGeometry(.017,.148,.536).translate(p.x,p.y,0),seal);
    shop.add('plate',new T.PlaneGeometry(.511,.12).rotateY(s*PI/2).translate(p.x+s*.009,p.y,0));
  }
}

// One removable wheel in local coordinates. Tyre shoulders, lip and brake
// rotor are concentric so the contact patch stays at the simulation radius.
export function wheel(shop,type,r) {
  const {hero}=shop;
  const width=type==='suv'?.112:.103;
  const alloy=type==='sedan'?.696:type==='hatch'?.656:.684;
  function ring(color,a,b,count=hero?80:16) {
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
  rotor(.532,.42,satin);
  if(hero) {
    ring(0x969b9f,[.471,.431],[.467,.431]);
    ring(0x484c50,[.395,.431],[.388,.431]);
    rotor(.31,.466,dark);
    for(const i of steps(20).slice(1)){
      const theta=2*PI*i;
      shop.add('wheel',new T.CircleGeometry(.004,6).translate(.438*r*cos(theta),.438*r*sin(theta),width*.44),dark);
    }
  }
  const count=type==='hatch'?6:5;
  for(let i=0;i<count;i++) {
    const angle=i*2*PI/count;
    for(const sign of hero?[-1,1]:[0]) {
      const point=(u,v,depth)=>{
        const rad=r*mix(.116,alloy-.028,u);
        const theta=angle+sign*(.10+.128*u)+(v-.5)*mix(hero?.45:.68,hero?.104:.236,u)+u*.095;
        return vec(rad*cos(theta),rad*sin(theta),width*(.93-.25*sin(PI*u)+depth));
      };
      shop.patch('wheel',chrome,hero?6:1,1,[0,0,1],(u,v)=>point(u,v,0));
      if(hero) for(const edge of [0,1]) {
        const normal=angle+(edge?1:-1)*PI/2;
        shop.patch('wheel',0x454c55,6,1,[cos(normal),sin(normal),0],(u,v)=>point(u,edge,-.21*v));
      }
    }
    if(hero) shop.oval('wheel',dark,vec(.137*r*cos(angle),.137*r*sin(angle),width*.962),.008,.008,.005,0,8);
  }
  rotor(.19,.95,0x939a9e);
  rotor(.087,.965,0x282f36);
}
