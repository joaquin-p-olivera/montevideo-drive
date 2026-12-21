import {Estuary} from './estuary.js';
import {drizzle} from './drizzle.js';
import {DefaultRenderingPipeline,Matrix,MeshBuilder,PointLight,SpotLight,StandardMaterial,Vector3} from '@babylonjs/core';
import {indirect} from './bounce.js';
import {solar} from './solar.js';
import {grade} from './daylight.js';

export function atmosphere(scene,camera,light,shadow,materials,pilot,settings,ao,reflection){
  const {heads,set}=indirect(scene,pilot,materials);
  const sky=materials.get('sky'),sea=materials.get('sea');
  const fill=scene.getLightByName('Diffuse sky');
  const post=new DefaultRenderingPipeline('Lens',true,scene,[camera],false);
  post.bloomThreshold=.93;
  post.bloomWeight=.126;
  post.bloomKernel=42;
  post.bloomScale=.5;
  post.bloomEnabled=settings.bloom;
  post.fxaaEnabled=settings.aa;
  post.prepare();
  post.automaticBuild=true;

  const fixtures=MeshBuilder.CreateBox('Luminaires',{width:.69,height:.075,depth:.3},scene);
  const lights=new Float32Array(heads.length*16);
  heads.forEach(([x,y,z,a],i)=>{
    Matrix.RotationY(a).setTranslationFromFloats(x+116,z+8.29-15,188-y).copyToArray(lights,16*i);
  });
  fixtures.thinInstanceSetBuffer('matrix',lights,16,true);
  const lamp=fixtures.material=new StandardMaterial('Warm LED',scene);
  lamp.disableLighting=true;
  lamp.emissiveColor.set(3.3,2.65,1.84);
  const local=new PointLight('Street light',Vector3.Zero(),scene);
  local.diffuse.set(1,.778,.516);
  local.range=20;
  const beam=new SpotLight('Dipped headlights',Vector3.Zero(),Vector3.Right(),1.05,2,scene);
  beam.range=33;
  beam.intensity=56;
  beam.diffuse.set(.84,.91,1);
  const front=Vector3.Zero();
  const rain=drizzle(scene);
  let dark=false,storm=false,nightLevel=0,time=0,style;
  const dome=scene.getMeshByName('sky');
  if(dome)scene.onBeforeRenderObservable.add(()=>dome.position.copyFrom(camera.position));
  const surf=sea&&new Estuary(sea);
  function update(p,clock){
    time=clock;
    rain(storm,pilot.rig.focus,clock);
    sky.albedoTexture.uOffset=(clock*(storm?.00063:.00021))%1;
    surf?.update(clock,storm);
    if(!dark)return;
    beam.direction.set(Math.cos(p.heading),p.pitch-.085,-Math.sin(p.heading)).normalize();
    beam.direction.scaleToRef(2.22,front);
    beam.position.copyFrom(pilot.rig.center).addInPlace(front);
    beam.position.y+=.86;
    const {x,z}=pilot.rig.focus;
    let nearest=Infinity,head;
    for(const item of heads){
      const d=(item[0]+116-x)**2+(188-item[1]-z)**2;
      if(d<nearest){nearest=d;head=item;}
    }
    if(head)local.position.set(head[0]+116,head[2]-6.8,188-head[1]);
    local.intensity=36*nightLevel*Math.max(0,1-nearest/560);
  }
  const windows=[];
  for(const [kind,mat] of materials){
    if(['display','shelter-display','shop-recess','tower','residential-pane'].includes(kind)||kind.startsWith('atlas')){
      if(!mat.albedoTexture)continue;
      mat.emissiveTexture??=mat.albedoTexture;
      if(kind==='shelter-display')mat.emissiveColor.set(.15,.15,.15);
      windows.push([mat,mat.emissiveColor.clone(),kind==='tower'?.55:kind==='residential-pane'?.15:.76]);
    }
  }
  let attached=true;
  function hour(h){
    const sun=solar(h,storm);
    const {day,lamps,dusk}=sun;
    const night=lamps>.5;
    const old=dark;
    dark=lamps>.001;
    nightLevel=lamps;
    const image=scene.imageProcessingConfiguration;
    if(style.graded){
      image.contrast=1.028+day*.076;
      image.exposure=1.27-.10*day+.065*dusk;
      image.vignetteWeight=.38;
    }
    scene.environmentIntensity=sun.sky;
    scene.fogColor.set(.028+day*(storm?.432:.572)+dusk*.19,
      .046+day*(storm?.474:.651)+dusk*.046,.095+day*(storm?.485:.699)-dusk*.04);
    scene.fogDensity=sun.density;
    sky.albedoColor.set(.009+(storm?.701:.851)*day+.34*dusk,
      .019+(storm?.621:.911)*day+.055*dusk,.058+(storm?.512:.982)*day-.03*dusk);
    light.direction.set(...sun.direction);
    const center=pilot.rig.focus;
    light.direction.scaleToRef(-105,light.position);
    light.position.x+=Math.round(center.x);
    light.position.y+=Math.round(center.y);
    light.position.z+=Math.round(center.z);
    light.intensity=sun.sun;
    light.diffuse.set(.45+.55*day+.22*dusk,.58+.39*day-.19*dusk,1-.084*day-.45*dusk);
    fill.intensity=.26+.40*day;
    fill.diffuse.set(.64+.12*day,.76+.13*day,1);
    fill.groundColor.set(.18+.29*day,.23+.19*day,.34+.035*day);
    lamp.emissiveColor.set(3.3*lamps,2.65*lamps,1.84*lamps);
    beam.intensity=56*lamps;
    if(old!==dark||!style.initialized){
      fixtures.setEnabled(dark);
      beam.setEnabled(dark);
      local.setEnabled(dark);
      style.initialized=true;
    }
    pilot.hero.night(night);
    // Preserve the source occupancy mask. Glass railings never emit light.
    materials.get('warm-room')?.emissiveColor.set(.24*lamps,.14*lamps,.067*lamps);
    materials.get('cool-room')?.emissiveColor.set(.32*lamps,.35*lamps,.39*lamps);
    for(const [mat,base,k] of windows){
      mat.emissiveColor.set(base.r*(1-lamps)+lamps*k,base.g*(1-lamps)+lamps*k*.88,base.b*(1-lamps)+lamps*k*.74);
    }
    set(night,style.bounce&&!storm,sun.hour);
    update(pilot.drive.state(),time);
    return night;
  }
  function apply(s){
    style={...s};
    storm=!!s.storm;
    const image=scene.imageProcessingConfiguration;
    grade(image,s.graded);
    image.vignetteEnabled=s.graded;
    scene.shadowsEnabled=s.shadows;
    // Attaching a pass appends it to the camera chain. Invalidate the
    // downstream passes as well to keep AO → SSR → lens ordering.
    if(attached!==s.ao||reflection.isEnabled!==s.ssr){
      if(attached!==s.ao){
        reflection.isEnabled=false;
        const manager=scene.postProcessRenderPipelineManager;
        if(s.ao)manager.attachCamerasToRenderPipeline(ao.name,camera);
        else manager.detachCamerasFromRenderPipeline(ao.name,camera);
        attached=s.ao;
      }
      reflection.isEnabled=s.ssr;
      post.prepare();
    }
    ao.totalStrength=1.52;
    shadow.filteringQuality=0;
    post.bloomEnabled=s.bloom;
    post.fxaaEnabled=s.aa;
    hour(Number.isFinite(s.hour)?s.hour:s.night?22:12);
  }
  apply(settings);
  return {apply,update,hour};
}
