import {mix,steps,vec,PI,sin,cos,abs,exp,dark,seal,chrome,satin} from './mesh.mjs';
import {openBed,cargoSide,cargoDoors,slider} from './utility.mjs';
import {profiles as designs} from '../../src/distant-cars.js';

export function shell(shop,type,t) {
  const {hero}=shop, {foot,crown,post,slope,rake,waist}=designs[type];
  const pickup=type==='pickup', van=type==='van', wagon=type==='wagon';
  const fleet=pickup||van||wagon;
  const suv=type==='suv'||pickup, sedan=type==='sedan';
  const l=t.L/2, w=t.W/2, a=t.wb/2, r=t.r, low=designs[type].low;
  const end=l-.165;
  const arch=r+(suv?.062:.054);
  const bottom=x=>low+.053*(x/end)**6;
  const top=x=>(pickup&&x<0)?waist:waist-.042*x-.122*Math.max(0,x/end)**4-.063*Math.max(0,-x/end)**4
    +.021*exp(-(((x-a)/.35)**2));
  const flank=(x,y,normal=false)=>{
    const h=(y-bottom(x))/(top(x)-bottom(x));
    const d=abs(x)-a;
    const wheel=exp(-((d/.46)**2));
    const inset=.028*exp(-(((h-.29)/.17)**2))*(1-wheel);
    if(normal) {
      // The narrow style lines below are smaller than the spacing of
      // normals on the street mesh. Smooth them in the reflection only.
      return w-.085*(x/end)**10-.086*(1-h)**5-.073*h**8+.021*wheel-.33*inset;
    }
    return w-.085*(x/end)**10-.086*(1-h)**5-.073*h**8
      +.021*wheel-.015*exp(-(((h-.767-.022*x)/.049)**2))-inset
      +.009*exp(-(((h-.185-.047*x)/.04)**2));
  };
  const side=(x,y,s)=>vec(x,y,s*flank(x,y));
  const crownLift=.037;
  // End panels bow in plan and tuck back under the bumper.
  const face=(s,f,h,raise=0)=>{
    const x=end*s,y=mix(bottom(x),top(x),h)+crownLift*(1-f*f)*h;
    const shoulder=s<0?.046:.068;
    const scoop=s<0?.038*exp(-(((h-.46)/.17)**2)):0;
    const roll=.165-.111*(1-h)**4-shoulder*h**5-scoop;
    return vec(x+s*(roll*(1-f**4)+raise),y,f*flank(x,mix(bottom(x),top(x),h)));
  };
  const xs=[-end];
  for(const axle of [-a,a]) {
    const start=xs.at(-1);
    for(const f of steps(hero?14:6).slice(1)) xs.push(mix(start,axle-arch,f));
    for(const f of steps(hero?38:16).slice(1)) xs.push(axle-arch*cos(PI*f));
  }
  const stop=xs.at(-1);
  for(const f of steps(hero?14:6).slice(1)) xs.push(mix(stop,end,f));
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
      // Ease the arch down to the rocker across a short bevel, not a
      // pair of overlapping columns of vertices on a single lateral plane.
      const stop=fleet?x+Math.sign(d*x)*.016:x;
      return d*x>0?[[stop,true],[x,false]]:[[x,false],[stop,true]];
    });
    const samples=X.map((_,i)=>i/(X.length-1));
    const sheet=shop.patch('paint',paint,samples,hero?22:8,s<0,(u,v)=>{
      const [x,down]=X[Math.round(u*(X.length-1))];
      return down?side(x,mix(bottom(x),top(x),v),s):skirt(x,v,s);
    });
    const joints=[];
    const pos=sheet.attributes.position;
    for(let i=0;i<pos.count;i++){
      const x=pos.getX(i), y=pos.getY(i);
      // Sample the continuous panel normal, not the thin diagonal facets
      // joining the two ends of each wheel cutout. This keeps highlights
      // smooth along the shoulder even with the cheaper street tessellation.
      if(fleet) {
        const dx=flank(x+.001,y,true)-flank(x-.001,y,true);
        const dy=flank(x,y+.001,true)-flank(x,y-.001,true);
        const normal=vec(-dx,-dy,s*.002).normalize();
        sheet.attributes.normal.setXYZ(i,normal.x,normal.y,normal.z);
      }
      const rear=pickup?x-foot[0]:van?(s>0?x+1.184:10):x+a+.023-.30*(1-y)**2;
      joints.push(x-post+.033*(1-y),rear,x-foot[1]+.103+.082*(1-y));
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
      if(pickup) for(const edge of [0,1]){
        const direction=edge?-1:1;
        shop.patch('body',0x26282c,2,2,[0,0,s],(u,v)=>{
          const p=lip(edge,u);
          const x=p.x+direction*(1-v)*.014;
          const q=side(x,mix(bottom(x),p.y,v),s);
          q.z+=s*(.01+.012*sin(PI*u));
          return q;
        });
      }
      const n=hero?40:16;
      shop.patch(suv?'body':'paint',suv?0x26282c:paint,n,hero?5:pickup?2:1,[0,0,s],lip);
      shop.patch('body',dark,n,1,[0,-1,0],(u,v)=>{
        const p=lip(u,0);p.z-=s*.36*v;return p;
      });
      shop.patch('body',seal,n,1,[0,0,s],(u,v)=>{
        const p=lip(u,0);return vec(p.x,mix(.163,p.y,v),s*(w-.30));
      });
    }
    shop.patch('body',suv?0x222429:dark,hero?18:4,2,[0,0,s],(u,v)=>{
      const x=mix(-a+arch,a-arch,u),p=side(x,low+.009+v*(suv?.074:.034),s);
      p.z+=s*.018;return p;
    });
    // Bumper return, tapered tail-light wings and a rising sill. The
    // diffuser continues around both corners, into the rear wheel opening.
    for(const sign of [-1,1]) {
      const band=sign===1?.744:suv?.772:.808;
      const thickness=.75*(sedan?.84:1)*(sign>0?.202:.229);
      const lens=sign===1?'front':'rear';
      const sweep=(u,v,offset)=>{
        const x=sign*(end-u*(sign>0?.194:suv?.32:.24));
        const q=band+.064*u+thickness*(v-.52)*(1-.79*u);
        const p=side(x,mix(bottom(x),top(x),q),s);
        p.z+=s*offset;return p;
      };
      // Join the outward-facing lenses and skirt to the end panels.
      // Keep the bezel visible when looking along either side of the car.
      const corner=(key,color,depth,v0,v1,offset)=>{
        shop.patch(key,color,2,hero?6:3,[sign,0,s],(u,v)=>{
          const q=mix(v0,v1,v);
          const a=face(sign,s,q,depth);
          const b=side(sign*end,mix(bottom(end*sign),top(end*sign),q),s);
          b.z+=s*offset;
          return a.lerp(b,u);
        });
      };
      corner('body',dark,.015,.002,suv?.212:.134,.011);
      corner('body',seal,.016,band-.52*thickness,band+.48*thickness,.009);
      corner(lens,sign>0?0xf7eed5:0xed1d25,.031,band+.13*thickness,band+.27*thickness,.014);
      shop.patch('body',sign>0?0x343638:0x630a0b,hero?13:5,3,[0,0,s],
        (u,v)=>sweep(u,v,.009));
      shop.patch(lens,sign>0?0xf7eed5:0xed1d25,hero?13:5,1,[0,0,s],
        (u,v)=>sweep(.90*u,.65+.14*v,.014));
      shop.patch('body',dark,hero?12:4,2,[0,0,s],(u,v)=>{
        const x=sign*mix(end,a+arch,u);
        const p=side(x,bottom(x)+v*mix((top(x)-bottom(x))*(suv?.212:.134),.026,u),s);
        p.z+=.011*s;return p;
      });
    }
    if(hero) {
      // Bevel the cladding at both ends of the rocker.
      shop.tube('body',suv?satin:dark,.007,steps(18).map(u=>{
        const x=mix(-a+arch,a-arch,u);
        const p=side(x,low+(suv?.061:.036),s);
        p.z+=s*.021;return p;
      }));
    }
    if(van) slider(shop,s,side,top,post);
    const handles=van?(s>0?[post+.16,post-.16]:[post+.16]):[post+.16,pickup?foot[0]+.17:-a+.24];
    for(const x of handles){
      const y=top(x)-.125,p=side(x,y,s);
      shop.oval('body',dark,p,.092,.022,.014,-.04,hero?16:6);
      p.z+=s*.016;
      shop.oval(van?'body':'paint',van?0x363a3f:paint,p,.084,.014,.019,-.04,hero?16:6);
    }
  }
  shop.patch('body',dark,2,2,[0,-1,0],(u,v)=>vec(end*(2*u-1),low,w*(2*v-1)*.87));
  // Each edge is shared by the roof, side daylight opening and windshield.
  const edge=(k,v)=>mix(foot[k],crown[k],v)+(k?1:-1)*(!k&&(pickup||van)?.013:.060)*sin(PI*v);
  const cabin=(u,v)=>{
    const x=mix(edge(0,v),edge(1,v),u);
    const edgeHeight=t.H-.052-(van?.066:sedan?.194:suv?.106:.176)*(u-.55)**2;
    const y=mix(top(x),edgeHeight,v)+.036*sin(PI*v);
    // Round the roof shoulder over the last centimetres of the pillars.
    const z=mix(flank(x,top(x)),w-rake,v)+.036*sin(PI*v)-(fleet?.047*v**16:0);
    return vec(x,y,z);
  };
  const wind=(k,f,v)=>{
    const p=cabin(k,v);
    p.x+=(k?1:-1)*(.118-.056*v)*(1-f*f);
    if(fleet) p.x+=(k?1:-1)*.037*(v-v**14)*(1-f*f);
    p.z*=f;
    p.y+=mix(crownLift,.052,v)*(1-f*f);
    return p;
  };
  shop.patch('paint',paint,hero?26:8,hero?20:6,[0,1,0],(u,v)=>{
    const f=2*v-1,p=cabin(u,1);
    p.x+=(2*u-1)*.062*(1-f*f);
    p.z*=f;p.y+=.052*(1-f*f);return p;
  });
  if(van&&hero) {
    // Stiffening ribs pressed into the long cargo roof.
    for(const f of [-.68,-.34,0,.34,.68]) {
      shop.patch('paint',paint,16,6,[0,1,0],(u,v)=>{
        const z=f+.061*(2*v-1);
        const p=cabin(.041+.716*u,1);
        p.z*=z;
        p.y+=.052*(1-z*z)+.011*sin(PI*v)*Math.min(1,16*u,16*(1-u));
        return p;
      });
    }
  }
  for(const k of [0,1]){
    const s=k?1:-1;
    const seg=hero?36:12;
    shop.patch('paint',paint,seg,hero?21:6,[s,0,0],(u,v)=>face(s,u*2-1,v));
    const deck=(u,v)=>{
      const f=u*2-1;
      const p=wind(k,f,0).lerp(face(s,f,1),v);
      const x=mix(foot[k],s*end,v);
      const curve=top(x)-mix(top(foot[k]),top(s*end),v);
      p.y+=curve+sin(PI*v)*(.019*(1-f*f)+.016*exp(-(((abs(f)-.72)/.1)**2)));
      p.z+=f*(flank(x,top(x))-mix(flank(foot[k],top(foot[k])),flank(s*end,top(s*end)),v));
      return p;
    };
    if(pickup&&!k) openBed(shop,deck);
    else shop.patch('paint',paint,seg,hero?14:6,[0,1,0],deck);
    if(!k&&van){
      cargoDoors(shop,wind,face,deck);
      continue;
    }
    if(fleet&&!hero&&k) {
      for(const f of [.096,.904]) shop.tube('body',dark,.004,steps(7).map(v=>deck(f,v)));
      for(const f of [-.989,.989]) shop.tube('body',seal,.012,steps(6).map(v=>wind(k,f,.986*v)));
    }
    if(hero) {
      for(const f of [.099,.901]) {
        shop.tube('body',dark,.003,steps(18).map(v=>deck(f,v)));
      }
      // Bonded glazing, edge seals and lower wiper blades.
      for(const f of [-.989,.989]) {
        shop.tube('body',seal,.012,steps(16).map(v=>wind(k,f,v)));
      }
      for(const f of k?[-.33,.50]:[.13]) {
        shop.tube('body',dark,.011,steps(14).map(u=>{
          const p=wind(k,f+(u-.5)*.76,.118+.043*u+.022*sin(PI*u));
          p.x+=s*.012;p.y+=.008;return p;
        }));
      }
      shop.tube('body',dark,.004,steps(30).map(u=>deck(.096+.808*u,.956)));
    }
    const panes=[0,.044,.079,.914,.962,1];
    // Black frit, painted header and cowl around the compound-curved panes.
    for(let j=0;j<5;j++){
      const key=['paint','body','glass','body','paint'][j];
      shop.patch(key,key==='paint'?paint:key==='glass'?0xb1bec6:seal,hero?24:10,j===2?(hero?14:6):1,[s,1,0],
        (u,v)=>wind(k,2*u-1,mix(panes[j],panes[j+1],v)));
    }
    if(!k&&!sedan&&!pickup){
      const foil=(u,v)=>{
        const f=(2*u-1)*.99;
        const p=wind(0,f,.95+.043*v);
        p.x-=(.145-.031*f*f)*sin(v*PI/2);p.y+=.019*sin(PI*v);return p;
      };
      const span=hero?28:10;
      shop.patch('paint',paint,span,4,[-1,1,0],foil);
      shop.patch('body',dark,span,2,[0,-1,0],(u,v)=>{
        const p=wind(0,(2*u-1)*.99,.908);
        return p.lerp(foil(u,1),v);
      });
      for(const f of [0,1]) shop.patch('paint',paint,4,1,[0,0,2*f-1],(u,v)=>{
        const p=wind(0,(2*f-1)*.99,.908-.018*u);
        return p.lerp(foil(f,u),v);
      });
      shop.tube('rear',0xef1712,.013,steps(8).map(f=>{
        const p=foil(.25+f*.5,.94);p.x-=.007;return p;
      }));
    }
  }
  for(const s of [-1,1]){
    const along=(u,v)=>{const p=cabin(u,v);p.z*=s;return p;};
    if(van) cargoSide(shop,s,along,edge,post);
    else sideWindows(shop,s,along,edge,{suv,sedan,wagon,pickup,slope,post});
    const mirror=along(van?.905:.856,.155);
    mirror.z+=s*.154;
    shop.tube('body',dark,.029,[along(van?.899:.83,.08),mirror.clone().add(vec(.019,-.032,0))]);
    shop.oval('body',dark,mirror,.082,.066,.128);
    shop.oval('paint',paint,mirror.clone().add(vec(.016,.019,0)),.081,.053,.127);
    shop.oval('glass',chrome,mirror.clone().add(vec(-.054,.004,0)),.034,.048,.099);
    if((suv&&!pickup)||wagon) shop.tube('body',satin,wagon?.016:.022,steps(hero?22:6).map(u=>{
      const p=along(.04+.92*u,1);
      p.z-=s*.055;p.y+=wagon?.017+.027*sin(PI*u):.021+.043*sin(PI*u);return p;
    }));
  }
  return face;
}

function sideWindows(shop,s,along,edge,{suv,sedan,wagon,pickup,slope,post}) {
  const {hero}=shop,paint=0xffffff;
  const bands=[0,.055,.103,.89,.94,1];
  for(let j=0;j<5;j++){
    // The centre band is divided at the B-post in metric space.
    const divisions=j===2?['paint','body','glass','body','glass','body','paint']:
      [j===0||j===4?'paint':'body'];
    divisions.forEach((key,i)=>{
      const color=key==='paint'?paint:key==='glass'?0xb9c7cb:j===1?chrome:seal;
      shop.patch(key,color,hero?16:j===2?4:9,j===2?(hero?14:6):(j===4&&(pickup||wagon)?2:1),[0,0,s],(u,q)=>{
        const v=mix(bands[j],bands[j+1],q);
        if(j!==2) return along(u,v);
        const length=edge(1,v)-edge(0,v);
        const middle=(post-.056*v-edge(0,v))/length;
        const back=(wagon?.063:suv?.068:sedan?.116:.159)+.054*(1-v)+slope*(1-v)**4;
        const b=[0,back-.023,back,middle-.058/length,middle+.058/length,.93,.95,1];
        return along(mix(b[i],b[i+1],u),v);
      });
    });
  }
  if((suv&&!pickup)||wagon) {
    shop.patch('body',seal,3,hero?16:4,[0,0,s],(u,v)=>{
      const p=along((wagon?.215:.226)+.056*v+.018*u,.102+.79*v);
      p.z+=s*.014;
      return p;
    });
  }
  if(hero) {
    shop.tube('body',seal,.010,steps(22).map(u=>along(u,.892)));
    shop.tube('body',dark,.004,steps(22).map(u=>along(u,.04)));
  }
}
