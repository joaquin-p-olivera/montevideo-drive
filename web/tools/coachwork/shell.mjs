import {mix,steps,vec,PI,sin,cos,abs,exp,dark,seal,chrome,satin} from './mesh.mjs';

// Lower and upper daylight openings are independently laid out for each
// silhouette. In particular a sedan has a separate deck behind the backlight.
const designs={
  suv:   {foot:[-1.91,1.14],crown:[-1.49,.30],post:-.26,slope:.094,rake:.18,waist:1.025},
  sedan: {foot:[-1.68,1.18],crown:[-.92,.27],post:-.21,slope:.078,rake:.24,waist:.918},
  hatch: {foot:[-1.76,1.04],crown:[-1.31,.18],post:-.29,slope:.115,rake:.20,waist:.903},
};

export function shell(shop,type,t) {
  const {hero}=shop, {foot,crown,post,slope,rake,waist}=designs[type];
  const suv=type==='suv', sedan=type==='sedan';
  const l=t.L/2, w=t.W/2, a=t.wb/2, r=t.r, low=suv?.238:.173;
  const end=l-.165;
  const arch=r+(suv?.081:.062);
  const bottom=x=>low+.053*(x/end)**6;
  const top=x=>waist-.042*x-.122*Math.max(0,x/end)**4-.063*Math.max(0,-x/end)**4
    +.021*exp(-(((x-a)/.35)**2));
  const flank=(x,y)=>{
    const h=(y-bottom(x))/(top(x)-bottom(x));
    const d=abs(x)-a;
    const wheel=exp(-((d/.46)**2));
    const inset=.028*exp(-(((h-.29)/.17)**2))*(1-wheel);
    return w-.060*(x/end)**8-.056*(1-h)**4-.049*h**9
      +.017*wheel-.009*exp(-(((h-.77)/.04)**2))-inset;
  };
  const side=(x,y,s)=>vec(x,y,s*flank(x,y));
  const crownLift=.037;
  // End panels bow in plan and tuck back under the bumper.
  const face=(s,f,h,raise=0)=>{
    const x=end*s,y=mix(bottom(x),top(x),h)+crownLift*(1-f*f)*h;
    const roll=.165-.043*(1-h)**8-.034*h**6;
    return vec(x+s*(roll*(1-f**6)+raise),y,f*flank(x,mix(bottom(x),top(x),h)));
  };
  const xs=[-end];
  for(const axle of [-a,a]) {
    const start=xs.at(-1);
    for(const f of steps(hero?14:4).slice(1)) xs.push(mix(start,axle-arch,f));
    for(const f of steps(hero?38:12).slice(1)) xs.push(axle-arch*cos(PI*f));
  }
  const stop=xs.at(-1);
  for(const f of steps(hero?14:4).slice(1)) xs.push(mix(stop,end,f));
  const base=x=>{
    const d=abs(abs(x)-a);
    return d>arch+.00001?bottom(x):r+Math.sqrt(Math.max(0,arch*arch-d*d));
  };
  const skirt=(x,f,s)=>side(x,mix(base(x),top(x),f),s);
  const paint=0xffffff;
  for(const s of [-1,1]) {
    // Cut through the sheet at the wells. Connect the ends to the rocker
    // with short vertical sections so a steering tyre stays inside the liner.
    const X=xs.flatMap(x=>{
      const d=abs(x)-a;
      if(abs(abs(d)-arch)>.00001) return [[x,false]];
      return [[x,d*x>0],[x,d*x<0]];
    });
    const samples=X.map((_,i)=>i/(X.length-1));
    const sheet=shop.patch('paint',paint,samples,hero?22:6,s<0,(u,v)=>{
      const [x,down]=X[Math.round(u*(X.length-1))];
      return down?side(x,mix(bottom(x),top(x),v),s):skirt(x,v,s);
    });
    const joints=[];
    const pos=sheet.attributes.position;
    for(let i=0;i<pos.count;i++){
      const x=pos.getX(i), y=pos.getY(i);
      joints.push(x-post+.033*(1-y),x+a+.023-.30*(1-y)**2,x-foot[1]+.103+.082*(1-y));
    }
    sheet.userData.joints=joints;
    for(const axle of [-a,a]){
      const lip=(u,v)=>{
        const angle=PI*u, R=arch+v*(suv?.044:.022);
        const x=axle+R*cos(angle),y=r+R*sin(angle);
        const p=side(x,y,s);
        p.z+=s*(.010+.012*sin(PI*v));
        return p;
      };
      const n=hero?40:12;
      shop.patch(suv?'body':'paint',suv?0x26282c:paint,n,hero?5:1,[0,0,s],lip);
      shop.patch('body',dark,n,1,[0,-1,0],(u,v)=>{
        const p=lip(u,0);p.z-=s*.30*v;return p;
      });
      shop.patch('body',seal,n,1,[0,0,s],(u,v)=>{
        const p=lip(u,0);return vec(p.x,mix(.163,p.y,v),s*(w-.34));
      });
    }
    shop.patch('body',suv?0x222429:dark,hero?18:4,2,[0,0,s],(u,v)=>{
      const x=mix(-a+arch,a-arch,u),p=side(x,low+.009+v*(suv?.074:.034),s);
      p.z+=s*.018;return p;
    });
    for(const x of [post+.16,-a+.24]){
      const y=top(x)-.125,p=side(x,y,s);
      shop.oval('body',dark,p,.092,.022,.014,-.04,hero?16:6);
      p.z+=s*.016;
      shop.oval('paint',paint,p,.084,.014,.019,-.04,hero?16:6);
    }
  }
  shop.patch('body',dark,2,2,[0,-1,0],(u,v)=>vec(end*(2*u-1),low,w*(2*v-1)*.87));
  // Each edge is shared by the roof, side daylight opening and windshield.
  const edge=(k,v)=>mix(foot[k],crown[k],v)+(k?1:-1)*.060*sin(PI*v);
  const cabin=(u,v)=>{
    const x=mix(edge(0,v),edge(1,v),u);
    const edgeHeight=t.H-.052-.115*(u-.55)**2;
    const y=mix(top(x),edgeHeight,v)+.036*sin(PI*v);
    const z=mix(flank(x,top(x)),w-rake,v)+.043*sin(PI*v);
    return vec(x,y,z);
  };
  const wind=(k,f,v)=>{
    const p=cabin(k,v);
    p.x+=(k?1:-1)*(.118-.056*v)*(1-f*f);
    p.z*=f;
    p.y+=mix(crownLift,.052,v)*(1-f*f);
    return p;
  };
  shop.patch('paint',paint,hero?26:8,hero?20:6,[0,1,0],(u,v)=>{
    const f=2*v-1,p=cabin(u,1);
    p.x+=(2*u-1)*.062*(1-f*f);
    p.z*=f;p.y+=.052*(1-f*f);return p;
  });
  for(const k of [0,1]){
    const s=k?1:-1;
    const seg=hero?36:12;
    shop.patch('paint',paint,seg,hero?21:6,[s,0,0],(u,v)=>face(s,u*2-1,v));
    shop.patch('paint',paint,seg,hero?14:4,[0,1,0],(u,v)=>{
      const f=u*2-1;
      const p=wind(k,f,0).lerp(face(s,f,1),v);
      const x=mix(foot[k],s*end,v);
      const curve=top(x)-mix(top(foot[k]),top(s*end),v);
      p.y+=curve+sin(PI*v)*(.019*(1-f*f)+.016*exp(-(((abs(f)-.72)/.1)**2)));
      p.z+=f*(flank(x,top(x))-mix(flank(foot[k],top(foot[k])),flank(s*end,top(s*end)),v));
      return p;
    });
    const panes=[0,.044,.079,.914,.962,1];
    // Black frit, painted header and cowl around the compound-curved panes.
    for(let j=0;j<5;j++){
      const key=['paint','body','glass','body','paint'][j];
      shop.patch(key,key==='paint'?paint:key==='glass'?0xb1bec6:seal,hero?24:10,j===2?(hero?14:4):1,[s,1,0],
        (u,v)=>wind(k,2*u-1,mix(panes[j],panes[j+1],v)));
    }
    if(!k&&!sedan){
      shop.patch('paint',paint,hero?28:10,4,[-1,1,0],(u,v)=>{
        const p=wind(0,(2*u-1)*.99,.95+.043*v);
        p.x-=.145*sin(v*PI/2);p.y+=.019*sin(PI*v);return p;
      });
      shop.tube('rear',0xef1712,.013,steps(8).map(f=>{
        const p=wind(0,f-.5,.982);p.x-=.139;return p;
      }));
    }
  }
  for(const s of [-1,1]){
    const along=(u,v)=>{const p=cabin(u,v);p.z*=s;return p;};
    const bands=[0,.055,.103,.89,.94,1];
    for(let j=0;j<5;j++){
      // The centre band is divided at the B-post in metric space.
      const divisions=j===2?['paint','body','glass','body','glass','body','paint']:
        [j===0||j===4?'paint':'body'];
      divisions.forEach((key,i)=>{
        const color=key==='paint'?paint:key==='glass'?0xb9c7cb:j===1?chrome:seal;
        shop.patch(key,color,hero?16:j===2?4:9,j===2?(hero?14:4):1,[0,0,s],(u,q)=>{
          const v=mix(bands[j],bands[j+1],q);
          if(j!==2) return along(u,v);
          const length=edge(1,v)-edge(0,v);
          const middle=(post-.056*v-edge(0,v))/length;
          const back=.134+.066*(1-v)+slope*(1-v)**4;
          const b=[0,back-.023,back,middle-.058/length,middle+.058/length,.93,.95,1];
          return along(mix(b[i],b[i+1],u),v);
        });
      });
    }
    const mirror=along(.856,.155);
    mirror.z+=s*.154;
    shop.tube('body',dark,.029,[along(.83,.08),mirror.clone().add(vec(.019,-.032,0))]);
    shop.oval('body',dark,mirror,.082,.066,.128);
    shop.oval('paint',paint,mirror.clone().add(vec(.016,.019,0)),.081,.053,.127);
    shop.oval('glass',chrome,mirror.clone().add(vec(-.054,.004,0)),.034,.048,.099);
    if(suv) shop.tube('body',satin,.022,steps(hero?22:6).map(u=>{
      const p=along(.04+.92*u,1);
      p.z-=s*.055;p.y+=.021+.043*sin(PI*u);return p;
    }));
  }
  return face;
}
