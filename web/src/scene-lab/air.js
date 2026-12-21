import * as THREE from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

// Metres in the simulator frame (east, -north). Do not use the screen
// depth as a shadow map: a tower behind the viewer can still block light.
export function roofField(ground) {
  const data = new Uint8Array(256 * 256);
  for (let row = 0; row < 256; row++)
    for (let x = 0; x < 256; x++) {
      const roof = ground.roofAt(x - 223.5, 319.5 - row);
      data[row * 256 + x] = Math.round(Math.min(255, Math.max(0, roof * 2)));
    }
  const tex = new THREE.DataTexture(data, 256, 256, THREE.RedFormat);
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

const vertexShader = 'varying vec2 vUv; void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}';
const fragmentShader = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tDiffuse, depthBuffer, roofs;
uniform mat4 inverseP, world;
uniform vec3 sunlight;
uniform float daylight, air, contact, solar;
vec2 cell(vec3 p){return (p.xz+vec2(224.,320.))/256.;}
float inside(vec2 uv){
  return 1.-smoothstep(.38,.5,max(abs(uv.x-.5),abs(uv.y-.5)));
}
float cover(vec3 p,float width){
  vec2 uv=cell(p);
  return inside(uv)*smoothstep(-width,width,127.5*texture2D(roofs,uv).r-p.y);
}
float sunlit(vec3 p){
  float shadow=0.;
  for(int j=1;j<=6;j++){
    float d=float(j*j)*1.48;
    shadow=max(shadow,cover(p+sunlight*d,1.15+.042*d));
  }
  return 1.-shadow;
}
void main(){
  vec4 src=texture2D(tDiffuse,vUv);
  gl_FragColor=src;
  if(daylight<.002) return;
  float z=texture2D(depthBuffer,vUv).r;
  vec4 v=inverseP*vec4(vUv*2.-1.,z*2.-1.,1.);
  vec3 eye=world[3].xyz;
  vec3 dir=normalize(mat3(world)*v.xyz);
  float d=length(v.xyz)/max(v.w,1e-6);
  vec3 p=eye+dir*d;
  vec3 c=src.rgb;
  float sky=smoothstep(650.,950.,d);
  float horizon=1.-smoothstep(.0,.44,dir.y);
  float phase=pow(max(0.,dot(dir,sunlight)),8.);
  vec3 normal=cross(dFdx(p),dFdy(p));
  vec3 n=normal*inversesqrt(max(dot(normal,normal),1e-14));
  // Sidewalk against a wall, recessed entries and the lower storeys
  // lose diffuse skylight. Trace from outside the surface to prevent
  // a facade from shadowing itself. Keep highlights and glass visible.
  float local=contact*inside(cell(p))*(1.-smoothstep(43.,92.,d));
  if(local>.001){
    vec3 origin=p+n*1.2;
    float blocked=0.;
    for(int i=0;i<8;i++){
      float angle=.3927+float(i)*.7854;
      vec3 l=vec3(cos(angle),.58,sin(angle));
      float w=max(0.,dot(n,l));
      blocked+=w*max(cover(origin+l*2.,1.2),.58*cover(origin+l*5.,1.75));
    }
    float shade=local*min(.52,.185*blocked);
    c*=1.-shade*vec3(1.,.94,.82)*(1.-smoothstep(.24,.85,dot(c,vec3(.28,.58,.14))));
  }
  if(air>.0){
    // Integrate direct scattering up to the first surface. The exponential
    // layer thins above the roofs. Fixed midpoints avoid temporal noise.
    float path=min(d,135.);
    float column=0., illuminated=0.;
    for(int k=0;k<9;k++){
      vec3 sampleP=eye+dir*(path*(float(k)+.5)/9.);
      float density=exp(-.038*max(0.,sampleP.y-12.));
      column+=density;
      illuminated+=density*sunlit(sampleP);
    }
    float extinction=1.-exp(-.00215*path*column/9.);
    vec3 inscatter=vec3(.16,.22,.31)+vec3(.58,.50,.38)*
      (.37+1.7*phase)*illuminated/max(column,.001);
    c=mix(c,inscatter,extinction*(1.-sky*(1.-horizon)));
  }
  // Preserve cloud separation when compressing the bright sky.
  c*=mix(vec3(1.),vec3(.59,.74,.92),sky*solar*(1.-.72*horizon));
  gl_FragColor.rgb=mix(src.rgb,c,clamp(daylight,0.,1.));
}`;

// Use the colour pass depth. The normal prepass deliberately excludes
// leaf cards, so using that depth here paints distant haze over the trees.
// Composer ping-pongs even across frames. Bind the current input every time.
class AirPass extends ShaderPass {
  render(renderer, output, input) {
    this.uniforms.depthBuffer.value = input.depthTexture;
    super.render(renderer, output, input);
  }
}

export function airPass(composer, light, ground, enabled) {
  for (const target of [composer.renderTarget1, composer.renderTarget2])
    target.depthTexture = new THREE.DepthTexture(target.width, target.height);
  return new AirPass(
    new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        ...light.hdr.uniforms,
        depthBuffer: { value: null },
        tDiffuse: { value: null },
        roofs: { value: roofField(ground) },
        air: { value: +enabled('air') },
        contact: { value: +enabled('contact') },
        solar: { value: +enabled('sun') },
      },
    })
  );
}

// Display-referred curve after the game's output transform. Preserve
// colour ratios near black and reduce chroma in the upper midtones.
export function printPass(night) {
  return new ShaderPass(
    new THREE.ShaderMaterial({
      vertexShader,
      depthTest: false,
      depthWrite: false,
      uniforms: { tDiffuse: { value: null }, night },
      fragmentShader: /* glsl */ `
      varying vec2 vUv;
      uniform sampler2D tDiffuse;
      uniform float night;
      void main(){
        vec4 src=texture2D(tDiffuse,vUv);
        float l=dot(src.rgb,vec3(.2126,.7152,.0722));
        float shadow=1.-smoothstep(.08,.55,l);
        float shoulder=smoothstep(.56,.98,l);
        float y=l+.018*shadow-.026*shoulder;
        vec3 tint=mix(vec3(-.008,.003,.013),vec3(.023,.008,-.019),smoothstep(.19,.74,l));
        vec3 c=vec3(y)+(src.rgb-l)*(.87-.1*shoulder)+tint*smoothstep(.0,.19,l);
        gl_FragColor=vec4(mix(c,src.rgb,night),src.a);
      }`,
    })
  );
}

// Reuse the moving cloud layer. Evaluate two extra frequencies in its
// tangent plane and estimate optical depth toward the sun, so a thin
// sunlit fringe and a thicker, cooler underside can coexist.
export function cloudRelief(sky) {
  const mat = sky.material;
  const marker = 'float threshold =';
  if (!mat.fragmentShader.includes(marker)) throw Error('Unexpected sky density field');
  mat.fragmentShader = mat.fragmentShader
    .replace(
      marker,
      /* glsl */ `
      vec2 windWarp=vec2(wisps,mass)*.29;
      float lobes=noise(bank*7.2+windWarp+evolve*.62);
      float fibres=noise(bank*29.+windWarp*2.+evolve);
      cloudNoise+=detail*(.15*lobes+.064*fibres);
      float threshold =`
    )
    .replace(
      'cloudColor += sunColor * silver',
      /* glsl */ `
      float cap=noise((bank+sunward*.12)*7.2+windWarp+evolve*.62);
      float lightPath=clamp((cap-lobes)*.72+.52*depth,-.45,.75);
      cloudColor*=1.-detail*lightPath;
      cloudColor += sunColor * silver`
    )
    .replace(
      'float altitude=smoothstep',
      `
      polarizer*=mix(vec3(.96),vec3(.61,.78,1.04),smoothstep(.08,.37,direction.y)*(1.-bankCover));
      float altitude=smoothstep`
    );
  mat.needsUpdate = true;
}
