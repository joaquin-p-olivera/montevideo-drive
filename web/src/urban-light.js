import * as THREE from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { SavePass } from 'three/addons/postprocessing/SavePass.js';

// Two concentric orthographic shadow maps. Only the main view contains
// two shadow-casting suns. The store reflection and probe use one or none.
// Three orders shadow casters stably, in scene traversal order.
export function detailSun(scene) {
  const chunks = THREE.ShaderChunk;
  const marker = 'directionalLightShadow = directionalLightShadows[ i ];';
  if (!chunks.lights_fragment_begin.includes(marker)) throw Error('Unexpected Three light loop');
  if (!chunks.lights_fragment_begin.includes('cascadeEdge')) {
    chunks.lights_fragment_begin = chunks.lights_fragment_begin.replace(
      marker,
      marker +
        /* glsl */ `
      #if NUM_DIR_LIGHT_SHADOWS == 2
        {
        vec2 cascadeEdge = abs(vDirectionalShadowCoord[1].xy - .5);
        float closeSun = 1.-smoothstep(.38,.49,max(cascadeEdge.x,cascadeEdge.y));
        #if UNROLLED_LOOP_INDEX == 0
          directLight.color *= 1.-closeSun;
        #else
          directLight.color *= closeSun;
        #endif
        }
      #endif
    `
    );
  }
  const light = new THREE.DirectionalLight();
  light.castShadow = true;
  const s = light.shadow;
  Object.assign(s.camera, { left: -42, right: 42, bottom: -42, top: 42, near: 1, far: 800 });
  s.camera.updateProjectionMatrix();
  s.mapSize.setScalar(2048);
  s.normalBias = 0.012;
  s.bias = -0.000025;
  s.radius = 1.35;
  scene.add(light, light.target);
  return light;
}

export function followSun(light, atmosphere, eye) {
  const target = light.target.position.copy(eye);
  const unit = 84 / light.shadow.mapSize.x;
  for (const axis of [atmosphere.right, atmosphere.up]) {
    const d = target.dot(axis);
    target.addScaledVector(axis, Math.round(d / unit) * unit - d);
  }
  light.position.copy(target).addScaledVector(atmosphere.sunDir, 360);
  light.color.copy(atmosphere.sun.color);
  light.intensity = atmosphere.sun.intensity;
  // Broader penumbra at low sun and under cloud. Keep the snapped
  // projection and sample count stable while the camera moves.
  const lowSun = 1 - THREE.MathUtils.smoothstep(atmosphere.sunDir.y, 0.08, 0.63);
  light.shadow.radius = 1.55 + 0.64 * lowSun + 1.6 * (atmosphere.climate?.fill ?? 0);
}

const vertexShader = `varying vec2 vUv;
void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }`;

// HDR pass. Gather diffuse radiance from a small neighbourhood and trace
// short reflections at grazing angles. Misses retain the existing probes.
const lighting = /* glsl */ `
uniform sampler2D tDiffuse, depthBuffer, normals;
uniform mat4 inverseP, projection, world;
uniform vec3 sunlight;
uniform float bounce, reflection, daylight, radiance;
varying vec2 vUv;
vec3 pointAt(vec2 uv){
  vec4 p=inverseP*vec4(uv*2.-1.,texture2D(depthBuffer,uv).r*2.-1.,1.);
  return p.xyz/p.w;
}
vec2 projectPoint(vec3 p){
  vec4 q=projection*vec4(p,1.);
  return .5+.5*q.xy/q.w;
}
bool outside(vec2 p){return any(greaterThan(abs(p-.5),vec2(.499)));}
void main(){
  vec4 base=texture2D(tDiffuse,vUv);
  gl_FragColor=base;
  vec3 p=pointAt(vUv);
  if(p.z < -68.) return;
  vec3 n=normalize(texture2D(normals,vUv).xyz*2.-1.);
  vec3 ray=normalize(p);
  float reach=1.-smoothstep(30.,68.,-p.z);
  vec3 indirect=vec3(0.);
  float occlusion=0., corner=0., tight=0.;
  if(bounce>0.){
    vec3 groundLight=vec3(0.);
    float solidAngle=0.;
    vec3 upAxis=mat3(transpose(world))*vec3(0.,1.,0.);
    vec2 dir=vec2(.8,.6);
    for(int i=0;i<12;i++){
      dir=mat2(-.737,.676,-.676,-.737)*dir;
      float r=(float(i)+.65)/12.;
      vec2 uv=vUv+dir*vec2(projection[0][0],projection[1][1])*(.035+1.1*r*r)/(-p.z);
      if(outside(uv)) continue;
      vec3 delta=pointAt(uv)-p;
      float d=length(delta);
      if(d<.025 || d>3.5) continue;
      vec3 l=delta/d;
      float visible=max(dot(n,l)-.055,0.)*(1.-smoothstep(.12,3.5,d));
      // Two local radii supplement the wide GTAO pass at window
      // reveals, tyres and curb edges. Reject distant silhouettes.
      corner+=visible*(.42+.58*(1.-smoothstep(.04,.54,d)));
      tight+=visible*(1.-smoothstep(.035,.34,d));
      vec3 emit=texture2D(normals,uv).xyz*2.-1.;
      // Diffuse exchange between opposing surfaces. Limit bright glass
      // and use the same depth taps for short-range contact shadows.
      vec3 incident=min(texture2D(tDiffuse,uv).rgb,vec3(1.8));
      float exchange=visible*max(dot(emit,-l),0.)/(1.+.63*d*d);
      indirect+=incident*exchange;
      // Reuse the twelve depth taps. Surfaces below the receiver can
      // illuminate soffits and lower facades. Reject edge-on emitters,
      // lights viewed through sky gaps and distant occlusion discontinuities.
      float projected=exchange*max(0.,dot(emit,upAxis))*max(0.,-dot(l,upAxis));
      groundLight+=min(incident,vec3(1.))*projected;
      solidAngle+=projected;
    }
    // Reuse the same horizon samples for a denser contact core. Keep
    // skylight in broader recesses and attenuate their indirect fill.
    float contact=min(.39,corner*.076+tight*.127);
    float core=daylight*min(.19,tight*.078);
    gl_FragColor.rgb*=1.-bounce*reach*(contact+core);
    // Short sun contact rays supplement the filtered map at thin joints.
    vec3 sun=mat3(transpose(world))*sunlight;
    if(dot(n,sun)>.08 && daylight>.05){
      for(int j=1;j<=5;j++){
        vec3 q=p+.03*n+sun*(float(j)*.075);
        vec2 uv=projectPoint(q);
        if(outside(uv)) break;
        float gap=pointAt(uv).z-q.z;
        occlusion=max(occlusion,smoothstep(.025,.09,gap)*(1.-smoothstep(.16,.36,gap)));
      }
    }
    vec3 albedo=sqrt(clamp(base.rgb,0.,1.));
    float openSky=1.-daylight*min(.74,contact+2.*core);
    vec3 fill=indirect*albedo*(.155+.135*daylight)*openSky;
    if(radiance*daylight>0.){
      float skyFacing=dot(n,upAxis);
      float wall=1.-max(0.,skyFacing);
      float luma=dot(base.rgb,vec3(.2126,.7152,.0722));
      float shade=1.-smoothstep(.12,.77,luma);
      // Irradiance is bounded independently of tap count. The sky term
      // affects sheltered midtones only and preserves tight contact cores.
      vec3 pavement=groundLight/(1.35+solidAngle);
      vec3 diffuseReturn=pavement*vec3(.64,.51,.39)*wall+.086*indirect;
      vec3 vault=vec3(.025,.038,.056)*(.52+.48*skyFacing);
      fill+=daylight*shade*openSky*albedo*(diffuseReturn+vault);
    }
    // Compose sun contact with ambient occlusion instead of subtracting
    // the full sun contribution again in already occluded corners.
    gl_FragColor.rgb+=reach*bounce*(fill-gl_FragColor.rgb*occlusion*.49*daylight);
  }
  vec3 reflected=reflect(ray,n);
  float grazing=pow(1.-clamp(dot(n,-ray),0.,1.),3.);
  float up=(mat3(world)*n).y;
  float weight=reflection*reach*grazing*(up>.85?.11:.24);
  if(weight<.012 || reflected.z>-.02) return;

  float previous=0.;
  for(int i=1;i<=16;i++){
    float stepLen=.08*float(i*i);
    vec3 q=p+n*.055+reflected*stepLen;
    vec2 uv=projectPoint(q);
    if(outside(uv)) break;
    float gap=pointAt(uv).z-q.z;
    if(gap>0.){
      // Refine the first depth crossing before accepting a reflection.
      for(int j=0;j<4;j++){
        float mid=(previous+stepLen)*.5;
        vec3 testPoint=p+n*.055+reflected*mid;
        vec2 candidate=projectPoint(testPoint);
        float delta=pointAt(candidate).z-testPoint.z;
        if(delta>0.){stepLen=mid;uv=candidate;gap=delta;}
        else previous=mid;
      }
      if(gap<.09+.045*stepLen){
        float edge=1.-smoothstep(.37,.49,max(abs(uv.x-.5),abs(uv.y-.5)));
        vec3 hit=texture2D(normals,uv).rgb*2.-1.;
        vec3 radiance=min(texture2D(tDiffuse,uv).rgb,vec3(2.));
        gl_FragColor.rgb=mix(gl_FragColor.rgb,radiance,weight*edge*max(dot(hit,-reflected),0.)*(1.-stepLen/21.));
      }
      break;
    }
    previous=stepLen;
  }
}`;

// Resolve display-space samples against reprojected history. Alpha stores
// view distance in the half-float history, before the final SMAA resolve.
const temporal = /* glsl */ `
uniform sampler2D tDiffuse, depthBuffer, history;
uniform mat4 inverseP, world, previousVP;
uniform float valid;
varying vec2 vUv;
void main(){
  vec4 p=inverseP*vec4(vUv*2.-1.,texture2D(depthBuffer,vUv).r*2.-1.,1.);
  p/=p.w;
  vec4 old=previousVP*world*p;
  vec2 uv=.5+.5*old.xy/max(old.w,.001);
  vec3 c=texture2D(tDiffuse,vUv).rgb;
  gl_FragColor=vec4(c,-p.z);
  if(valid<.5 || old.w<=0. || -p.z>350. || any(greaterThan(abs(uv-.5),vec2(.499)))) return;
  vec4 prev=texture2D(history,uv);
  float tolerance=.035+.012*old.w;
  #ifdef STABLE_TAA
    // Bilinear alpha can put a railing halfway between the building and
    // the street. Retry its nearest texel only on failed distant edges.
    float confidence=1.;
    if(abs(prev.a-old.w)>tolerance){
      if(old.w<8.) return;
      prev=texelFetch(history,ivec2(uv*vec2(textureSize(history,0))),0);
      confidence=.6;
    }
  #endif
  if(abs(prev.a-old.w)>tolerance) return;
  vec2 px=1./vec2(textureSize(tDiffuse,0));
  vec3 lo=c, hi=c;
  for(int i=0;i<4;i++){
    vec2 d=i<2?vec2(px.x,0.):vec2(0.,px.y);
    vec3 s=texture2D(tDiffuse,vUv+(i%2==0?d:-d)).rgb;
    lo=min(lo,s);hi=max(hi,s);
  }
  vec3 clipped=clamp(prev.rgb,lo,hi);
  float delta=length(prev.rgb-c);
  float weight=.72*(1.-smoothstep(.03,.36,delta));
  #ifdef STABLE_TAA
    // A subpixel stripe can change by much more than the ordinary colour
    // threshold. Keep partial coverage only when today's neighbourhood
    // still supports that colour. Reject full contrast flips and fast pans.
    float coverage=1.-smoothstep(.28,.88,delta/max(.04,length(hi-lo)));
    float supported=1.-smoothstep(.02,.10,length(prev.rgb-clipped));
    float motion=1.-smoothstep(6.,18.,length((uv-vUv)/px));
    float edge=.46*smoothstep(8.,22.,old.w)*coverage*supported*motion;
    weight=confidence*max(weight,edge);
  #endif
  gl_FragColor.rgb=mix(c,clipped,weight);
}`;

export function urbanLight(camera, gtao, params, radiance = false) {
  const save = new SavePass();
  const shared = {
    tDiffuse: { value: null },
    depthBuffer: { value: gtao.depthTexture },
    inverseP: { value: camera.projectionMatrixInverse },
    world: { value: camera.matrixWorld },
  };
  const enabled = (k) => Number(params.get(k) !== '0');
  const hdr = new ShaderPass(
    new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader: lighting,
      uniforms: {
        ...shared,
        radiance: { value: Number(radiance) },
        normals: { value: gtao.normalTexture },
        projection: { value: camera.projectionMatrix },
        bounce: { value: enabled('ssgi') },
        reflection: { value: enabled('ssr') },
        daylight: { value: 1 },
        sunlight: { value: new THREE.Vector3() },
      },
    })
  );
  const previousVP = new THREE.Matrix4();
  const stableTaa = enabled('stableTaa');
  const resolve = new ShaderPass(
    new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader: temporal,
      uniforms: {
        ...shared,
        tDiffuse: { value: null },
        history: { value: save.renderTarget.texture },
        previousVP: { value: previousVP },
        valid: { value: 0 },
      },
      defines: stableTaa ? { STABLE_TAA: 1 } : {},
    })
  );
  // Resolve first, then blur the display only. Never feed the shutter
  // samples back into history. Motion is camera-only and opt-in.
  const shutter = THREE.MathUtils.clamp(Number(params.get('blur')) || 0, 0, 1);
  const motion = new ShaderPass(
    new THREE.ShaderMaterial({
      vertexShader,
      uniforms: {
        ...shared,
        previousVP: { value: previousVP },
        valid: resolve.uniforms.valid,
        shutter: { value: shutter },
      },
      fragmentShader: `
    uniform sampler2D tDiffuse,depthBuffer;
    uniform mat4 previousVP,world,inverseP;
    uniform float valid,shutter;
    varying vec2 vUv;
    void main(){
      vec4 col=texture2D(tDiffuse,vUv);
      gl_FragColor=col;
      if(valid<.5 || col.a>160.) return;
      vec4 p=inverseP*vec4(vUv*2.-1.,texture2D(depthBuffer,vUv).r*2.-1.,1.);
      vec4 old=previousVP*world*(p/p.w);
      if(old.w<=0.) return;
      vec2 drift=(.5+.5*old.xy/old.w-vUv)*shutter;
      float radius=length(drift*vec2(textureSize(tDiffuse,0)));
      if(radius<1.3) return;
      drift*=min(1.,12./radius);
      float total=1.;
      for(int i=1;i<=6;i++){
        vec4 sampleColor=texture2D(tDiffuse,vUv+drift*(float(i)/6.));
        float w=1.-smoothstep(.03,.14,abs(sampleColor.a-col.a)/max(.3,col.a));
        gl_FragColor.rgb+=sampleColor.rgb*w;
        total+=w;
      }
      gl_FragColor.rgb/=total;
    }`,
    })
  );
  // Never move the projection to antialias a stationary view. SMAA handles
  // edges at pixel centres. While travelling, reproject the previous frame
  // with depth rejection, without feeding a four-phase offset to the display.
  const lastView = new THREE.Matrix4();
  const relativeView = new THREE.Matrix4();
  const lastProjection = new THREE.Matrix4();
  let haveView = false,
    haveHistory = false,
    width = 0,
    height = 0;
  const taa = enabled('taa') && (!params.has('test') || params.has('taa'));
  return {
    hdr,
    passes: taa ? [resolve, save, ...(shutter ? [motion] : [])] : [],
    reset() {
      haveView = haveHistory = false;
    },
    begin(atmosphere) {
      hdr.uniforms.daylight.value = (1 - atmosphere.night) * (atmosphere.climate?.sun ?? 1);
      hdr.uniforms.sunlight.value.copy(atmosphere.sunDir);
      if (!taa) return;
      const target = save.renderTarget;
      if (
        width !== target.width ||
        height !== target.height ||
        !lastProjection.equals(camera.projectionMatrix)
      ) {
        haveView = haveHistory = false;
        width = target.width;
        height = target.height;
        lastProjection.copy(camera.projectionMatrix);
      }
      const moving = haveView && !lastView.equals(camera.matrixWorldInverse);
      if (stableTaa && moving && haveHistory) {
        // Reject a cut (>6 m or >30° in a single frame), independent of
        // cumulative travel since the last visibility update. A rigid
        // rotation's trace is 1 + 2 cos(angle), including pitch and roll.
        const m = relativeView.multiplyMatrices(lastView, camera.matrixWorld).elements;
        if (m[12] ** 2 + m[13] ** 2 + m[14] ** 2 > 36 || m[0] + m[5] + m[10] < 1 + Math.sqrt(3))
          haveHistory = false;
      }
      lastView.copy(camera.matrixWorldInverse);
      haveView = true;
      resolve.uniforms.valid.value = Number(moving && haveHistory);
      // Skip both full-screen passes at rest. The first frame after a
      // stop or cut must seed a fresh history before blending again.
      resolve.enabled = save.enabled = moving;
      motion.enabled = moving && haveHistory;
    },
    end() {
      if (!taa) return;
      haveHistory = save.enabled;
      if (haveHistory) previousVP.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    },
  };
}
