// Surfaces specific to light commercial vehicles. All geometry stays in
// vehicle space and is welded into the same material groups as the fleet.
import {mix,steps,vec,PI,sin,dark,seal,satin} from './mesh.mjs';

// Replace the pickup rear deck with a true aperture. Each rim strip takes
// its outer edge from the shell and interpolates to the same liner corners.
export function openBed(shop,deck) {
  const bound=(u,v)=>vec(mix(-1.125,-2.381,v),1.17,mix(-.682,.682,u));
  for(const end of [0,1]) for(const side of [false,true]) {
    const sample=(surface,u)=>side?surface(end,u):surface(u,end);
    const n=side?6:12;
    shop.patch('paint',0xffffff,n,2,[0,1,0],(u,v)=>
      sample(deck,u).lerp(sample(bound,u),v));
    shop.patch('body',0x333638,n,1,[0,1,0],(u,v)=>{
      const p=sample(deck,u).lerp(sample(bound,u),.42+.58*v);
      p.y+=.004;
      return p;
    });
    shop.patch('body',0x23262a,1,1,side?[0,0,1-2*end]:[2*end-1,0,0],(u,v)=>{
      const p=sample(bound,u);
      p.y=mix(.834,1.174,v);
      return p;
    });
  }
  // Corrugated bed mat. The floor clears the peak of both rear wheel liners.
  shop.patch('body',0x393c40,40,1,[0,1,0],(u,v)=>{
    const p=bound(u,v);
    p.y=.835+.011*sin(PI*20*u)**2;
    return p;
  });
  // Tubular hoop follows the cab and returns to two braced feet.
  shop.tube('body',0x575d61,.044,[
    vec(-1.22,1.152,-.723),vec(-1.119,1.513,-.663),vec(-1.091,1.632,-.612),
    vec(-1.083,1.657,-.472),vec(-1.083,1.657,.472),vec(-1.091,1.632,.612),
    vec(-1.119,1.513,.663),vec(-1.22,1.152,.723)
  ],8);
  for(const s of [-1,1]) {
    shop.tube('body',0x575d61,.036,[vec(-1.113,1.51,.667*s),vec(-1.703,1.155,.735*s)],6);
    shop.tube('body',dark,.046,[vec(-1.03,.281,.86*s),vec(-.96,.237,.938*s),
      vec(-.42,.23,.938*s),vec(.42,.23,.938*s),vec(.96,.237,.938*s),vec(1.03,.281,.86*s)],6);
  }
}

// Sliding door furniture lives on the kerb side. The rubbing strip on the
// opposite broad panel carries on to the edge of the front wheel well.
export function slider(shop,s,side,top,post) {
  const at=(x,y,d)=>{
    const p=side(x,y,s);
    p.z+=s*d;
    return p;
  };
  for(const [x0,x1] of [[-.971,post-.009],[post+.009,.971]]) {
    shop.patch('body',0x272a2d,shop.hero?20:6,4,[0,0,s],(u,v)=>{
      const x=mix(x0,x1,u);
      return at(x,.451+.074*v,.012+.013*sin(PI*v));
    });
  }
  if(s>0) {
    shop.patch('body',dark,shop.hero?24:8,2,[0,0,s],(u,v)=>{
      const x=mix(-1.98,-1.153,u);
      return at(x,top(x)-.127+.036*v,.013);
    });
    if(shop.hero) shop.tube('body',satin,.004,steps(14).map(u=>{
      const x=mix(-1.961,-1.168,u);
      return at(x,top(x)-.118,.019);
    }));
  }
}

const ramp=t=>Math.min(1,Math.max(0,t));
const recess=(u,v)=>.024*ramp((Math.min(v,1-v)-.11)*18)*ramp((Math.min(u,1-u)-.075)*26);
const stamps=[0,.074,.117,.171,.34,.5,.66,.829,.883,.926,1];

// One deep-drawn cargo panel per side. The front glass terminates at the
// B-pillar instead of turning the utility van into a glazed people carrier.
export function cargoSide(shop,s,along,edge,post) {
  const out=[0,0,s];
  const panel=(u,v)=>{
    const length=edge(1,v)-edge(0,v);
    const p=along((post-edge(0,v))/length*u,v);
    p.z-=s*recess(u,v);
    return p;
  };
  const flank=shop.patch('paint',0xffffff,stamps,stamps,out,panel);
  const {position}=flank.attributes;
  flank.userData.joints=[];
  for(let i=0;i<position.count;i++) {
    const x=position.getX(i);
    flank.userData.joints.push(x-post,s>0?x+1.184:10,10);
  }
  const cols=[0,.032,.064,.881,.916,1],rows=[0,.068,.105,.839,.878,1];
  for(let row=0;row<5;row++) for(let col=0;col<5;col++){
    const range=Math.min(row,col,4-row,4-col);
    const key=['paint','body','glass'][range];
    const n=shop.hero?16:6;
    shop.patch(key,[0xffffff,seal,0xb9c7cb][range],col===2?n:1,row===2?n:1,out,(u,v)=>{
      const q=mix(cols[col],cols[col+1],u),h=mix(rows[row],rows[row+1],v);
      return along(mix((post-edge(0,h))/(edge(1,h)-edge(0,h)),1,q),h);
    });
  }
  if(shop.hero) {
    shop.tube('body',seal,.005,steps(24).map(v=>panel(1,v)));
    shop.tube('body',dark,.006,steps(22).map(u=>panel(u,.968)));
  }
}

export function cargoDoors(shop,wind,face,deck) {
  // Asymmetric split so the larger leaf can open independently.
  const split=-.212;
  const out=[-1,0,0];
  for(const s of [-1,1]) {
    const cap=(u,v)=>{
      const p=wind(0,mix(split,s,u),v);
      p.x+=recess(u,v);
      return p;
    };
    shop.patch('paint',0xffffff,stamps,stamps,out,cap);
    shop.patch('body',seal,1,8,out,(u,v)=>{
      const p=wind(0,s*(.901+.019*u),v);
      p.x-=.009;
      return p;
    });
    const lamp=(color,key,y,h,d)=>{
      shop.patch(key,color,3,6,out,(u,v)=>{
        const p=wind(0,s*(.757+.122*u),y+h*v);
        p.x-=d;
        return p;
      });
    };
    lamp(0x71090d,'body',.065,.751,.016);
    lamp(0xf42622,'rear',.086,.205,.022);
    lamp(0xdcdedd,'body',.331,.124,.022);
    lamp(0xfd6e29,'body',.46,.104,.022);
    lamp(0xe31c23,'rear',.61,.17,.022);
  }
  const n=shop.hero?24:8;
  shop.tube('body',seal,.006,[
    ...steps(n).map(v=>face(-1,split,.27+.73*v,.01)),
    ...steps(5).slice(1).map(v=>deck(.5*(split+1),1-v)),
    ...steps(n).slice(1).map(v=>wind(0,split,v))
  ]);
  shop.patch('rear',0xff180e,8,1,out,(u,v)=>{
    const p=wind(0,.45*u-.094,.915+.047*v);
    p.x-=.009;
    return p;
  });
}
