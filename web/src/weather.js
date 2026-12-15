import * as THREE from 'three';

export const climates = {
  clear:  { cloud:.44, density:.67, sun:1,    fill:0,    haze:1,    rain:0 },
  cloudy: { cloud:.97, density:2.1, sun:.065, fill:1.54, haze:2.4,  rain:0 },
  wet:    { cloud:.68, density:1.1, sun:.61,  fill:.45,  haze:1.54, rain:1 }
};

// Estimate direct sun visibility from the city height grid. Avoid a
// synchronous framebuffer read and adapt more slowly entering shade.
export function exposure(ground,eye,sun,dt,previous) {
  let blocked=0;
  for (let d=2;d<=60;d+=2) {
    const h=ground.roofAt(eye.x+d*sun.x,-eye.z-d*sun.z);
    blocked=Math.max(blocked,THREE.MathUtils.smoothstep(h-eye.y-d*sun.y,0,3));
  }
  const goal=1+.32*blocked;
  return THREE.MathUtils.damp(previous,goal,goal>previous?1.7:4,dt);
}

// Display-space film curve. Preserve neutral midtones, cool deep shade,
// and roll off bright plaster without clipping its warm highlights.
export function filmLUT() {
  const n=17, pixels=new Uint8Array(n**3*4);
  let i=0;
  for(let b=0;b<n;b++) for(let g=0;g<n;g++) for(let r=0;r<n;r++) {
    const rgb=[r/16,g/16,b/16];
    const l=.2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2];
    const tone=THREE.MathUtils.smoothstep(l,.19,.83);
    for(const [k,x] of rgb.entries()){
      const y=x+.42*x*(1-x)*(2*x-1);
      const tint=THREE.MathUtils.lerp([-.028,.002,.038][k],[.028,.006,-.025][k],tone);
      pixels[i++]=Math.round(255*THREE.MathUtils.clamp(y+tint*4*l*(1-l),0,1));
    }
    pixels[i++]=255;
  }
  const lut=new THREE.Data3DTexture(pixels,n,n,n);
  lut.minFilter=lut.magFilter=THREE.LinearFilter;
  lut.needsUpdate=true;
  return lut;
}
