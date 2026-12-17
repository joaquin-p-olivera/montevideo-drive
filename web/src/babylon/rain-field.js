// Tileable low frequency depressions and broken edges. The mask describes
// surface water after rain, not surveyed drainage. G = roughness, B = F0 proxy.
export function rainField(size=512){
  let state=721;
  const noise=Float32Array.from({length:256**2},()=>((state=Math.imul(state,1664525)+1013904223>>>0)/4294967296));
  const fade=t=>t*t*(3-2*t);
  const mix=(a,b,t)=>a+(b-a)*t;
  function octave(u,v,n){
    const x=Math.floor(u*n),y=Math.floor(v*n);
    const get=(i,j)=>noise[(i%n)+256*(j%n)];
    const fx=fade(u*n-x),fy=fade(v*n-y);
    return mix(mix(get(x,y),get(x+1,y),fx),mix(get(x,y+1),get(x+1,y+1),fx),fy);
  }
  const out=new Uint8ClampedArray(size*size*4);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const u=x/size,v=y/size;
    const h=.44*octave(u,v,4)+.28*octave(u,v,8)+.15*octave(u,v,16)+
      .08*octave(u,v,32)+.04*octave(u,v,64)+.01*octave(u,v,128);
    const water=fade(Math.max(0,Math.min(1,(h-.46)/.094)));
    const i=(x+y*size)*4;
    out[i]=255;
    out[i+1]=Math.round(217-193*water);
    out[i+2]=Math.round(3+113*water);
    out[i+3]=255;
  }
  return out;
}
