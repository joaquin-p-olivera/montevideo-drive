import * as THREE from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

// One metre texels around the intersection. Store the sky and wall
// fractions of the upper hemisphere, street height and open ground.
// Precompute once, not as the camera moves. A roof is an occluder,
// never a source of illumination below the street.
export function bakeTransfer(ground) {
  const size = 128,
    data = new Uint8Array(size * size * 4);
  const directions = Array.from({ length: 16 }, (_, i) => [
    Math.cos((i * Math.PI) / 8),
    Math.sin((i * Math.PI) / 8),
  ]);
  for (let row = 0; row < size; row++)
    for (let col = 0; col < size; col++) {
      const x = col + 0.5 - 160,
        y = row + 0.5 + 128,
        z = ground.heightAt(x, y);
      let sky = 0,
        wall = 0;
      for (const [dx, dy] of directions) {
        let horizon = 0,
          close = 0;
        for (const d of [2, 4, 7, 11, 16, 23, 32]) {
          const roof = ground.roofAt(x + d * dx, y + d * dy);
          const rise = Math.max(0, roof - z - 1.5);
          const blocked = (rise * rise) / (d * d + rise * rise);
          if (blocked > horizon) {
            close += (blocked - horizon) / (1 + d * 0.065);
            horizon = blocked;
          }
        }
        sky += 1 - horizon;
        wall += close;
      }
      const i = (row * size + col) * 4;
      data[i] = Math.round((sky * 255) / 16);
      data[i + 1] = Math.round((wall * 255) / 16);
      data[i + 2] = Math.max(0, Math.min(255, Math.round(z * 6)));
      data[i + 3] = ground.roofAt(x, y) > z + 2 ? 0 : 255;
    }
  const texture = new THREE.DataTexture(data, size, size);
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

const fragmentShader = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tDiffuse, depthBuffer, normals, transfer;
uniform mat4 projection, inverseP, world;
uniform float daylight, wet;
vec3 viewPoint(vec2 uv){
  vec4 v=inverseP*vec4(uv*2.-1.,texture2D(depthBuffer,uv).x*2.-1.,1.);
  return v.xyz/v.w;
}
vec2 projectUv(vec3 p){
  vec4 q=projection*vec4(p,1.);
  return .5+.5*q.xy/q.w;
}
float edge(vec2 uv){
  return 1.-smoothstep(.405,.5,max(abs(uv.x-.5),abs(uv.y-.5)));
}
vec3 normalAt(vec2 uv){
  vec3 n=texture2D(normals,uv).rgb*2.-1.;
  return n*inversesqrt(max(dot(n,n),.0001));
}
#ifdef EXTENDED_GI
// Integrate only new solid angle in each direction. This supplements
// Ultra's short contact kernel with a longer, colour-carrying bounce.
vec3 gatherLight(vec3 p,vec3 n){
  vec3 sum=vec3(0.);
  vec2 dir=vec2(.915,.403);
  for(int j=0;j<6;j++){
    dir=mat2(.5,.866,-.866,.5)*dir;
    float horizon=.04;
    for(int k=1;k<=4;k++){
      float radius=.44*float(k*k);
      vec2 uv=vUv+dir*vec2(projection[0][0],projection[1][1])*(.5*radius/-p.z);
      if(edge(uv)<=0.) break;
      vec3 delta=viewPoint(uv)-p;
      float d=length(delta);
      if(d<.28 || d>9.) continue;
      vec3 l=delta/d;
      float incidence=dot(l,n);
      float area=max(0.,incidence-horizon);
      horizon=max(incidence,horizon);
      if(area<=0.) continue;
      float exitance=max(0.,dot(normalAt(uv),-l));
      vec3 energy=min(texture2D(tDiffuse,uv).rgb,vec3(2.));
      sum+=energy*(area*exitance*edge(uv)/(1.+.085*d*d));
    }
  }
  return sum/6.;
}
#endif
#ifdef WET_SSR
// Bracket the first visible surface, then converge on its front face.
// Screen edges, back faces and gaps keep the underlying planar reflection.
vec4 trace(vec3 origin,vec3 ray){
  float start=.12;
  for(int i=1;i<=26;i++){
    float end=.13+.048*float(i*i);
    vec2 uv=projectUv(origin+ray*end);
    if(edge(uv)<=0.) break;
    float gap=viewPoint(uv).z-origin.z-ray.z*end;
    if(gap<=0.){start=end;continue;}
    for(int j=0;j<5;j++){
      float mid=(start+end)*.5;
      vec2 sampleUv=projectUv(origin+ray*mid);
      float dz=viewPoint(sampleUv).z-origin.z-ray.z*mid;
      if(dz>0.){end=mid;uv=sampleUv;gap=dz;}
      else start=mid;
    }
    float allowed=.075+.021*end;
    float confidence=(1.-smoothstep(.3*allowed,allowed,gap))*edge(uv)
        *smoothstep(.02,.38,dot(-ray,normalAt(uv)))*(1.-smoothstep(21.,32.,end));
    if(confidence>0.){
      vec2 blur=vec2(.0,.0008+.00009*end);
      vec3 light=.5*texture2D(tDiffuse,uv).rgb+
        .25*(texture2D(tDiffuse,uv+blur).rgb+texture2D(tDiffuse,uv-blur).rgb);
      return vec4(min(light,vec3(3.)),confidence);
    }
    break;
  }
  return vec4(0.);
}
#endif
void main(){
  vec4 hdr=texture2D(tDiffuse,vUv);
  gl_FragColor=hdr;
  vec3 p=viewPoint(vUv);
  if(p.z< -62. || p.z>-.32) return;
  vec3 pos=(world*vec4(p,1.)).xyz;
  vec2 grid=(vec2(pos.x,-pos.z)-vec2(-160.,128.))/128.;
  float fade=edge(grid)*(1.-smoothstep(37.,62.,-p.z));
  if(fade<=0.) return;
  vec4 field=texture2D(transfer,grid);
  vec3 n=normalAt(vUv);
  float up=(mat3(world)*n).y, h=pos.y-field.b*42.5;
  #ifdef EXTENDED_GI
    vec3 source=gatherLight(p,n);
    vec3 reflectance=sqrt(clamp(hdr.rgb,0.,1.));
    float low=1.-smoothstep(2.,10.,abs(h));
    float exposure=field.r*(1.-.85*max(up,0.));
    vec3 groundBounce=vec3(.126,.102,.076)*exposure;
    vec3 facadeBounce=vec3(.128,.109,.096)*field.g;
    // Keep black level and avoid double-lighting emissive panels.
    float headroom=1.-smoothstep(.24,1.15,max(hdr.r,max(hdr.g,hdr.b)));
    gl_FragColor.rgb+=fade*headroom*reflectance*(1.56*source+
      daylight*low*(groundBounce+facadeBounce));
  #endif
  #ifdef WET_SSR
    vec3 eye=normalize(p), ray=reflect(eye,n);
    float film=wet*smoothstep(.86,.98,up)*(1.-smoothstep(.22,.48,abs(h)))*field.a;
    if(ray.z<-.05 && film>.035){
      vec4 reflected=trace(p+.045*n,ray);
      float grazing=pow(1.-clamp(dot(n,-eye),0.,1.),3.);
      float weight=film*fade*reflected.a*(.12+.54*grazing);
      gl_FragColor.rgb=mix(gl_FragColor.rgb,reflected.rgb,weight);
    }
  #endif
}`;

export function transferPass(light, ground, wet, gi, ssr) {
  const pass = new ShaderPass(
    new THREE.ShaderMaterial({
      defines: { ...(gi ? { EXTENDED_GI: 1 } : {}), ...(ssr ? { WET_SSR: 1 } : {}) },
      vertexShader: 'varying vec2 vUv; void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader,
      uniforms: {
        ...light.hdr.uniforms,
        tDiffuse: { value: null },
        wet,
        transfer: { value: bakeTransfer(ground) },
      },
      depthTest: false,
      depthWrite: false,
    })
  );
  return pass;
}
