import {drizzle} from './drizzle.js';
import {DefaultRenderingPipeline,Matrix,MeshBuilder,PointLight,SpotLight,StandardMaterial,Vector3} from '@babylonjs/core';
import {indirect} from './bounce.js';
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
  let dark=false,storm=false;
  function update(p,clock){
    rain(storm,pilot.rig.center,clock);
    if(sea)sea.bumpTexture.uOffset=clock*.018;
    if(!dark)return;
    beam.direction.set(Math.cos(p.heading),p.pitch-.085,-Math.sin(p.heading)).normalize();
    beam.direction.scaleToRef(2.22,front);
    beam.position.copyFrom(pilot.rig.center).addInPlace(front);
    beam.position.y+=.86;
    let nearest=Infinity,head;
    for(const item of heads){
      const d=(item[0]-p.x)**2+(item[1]-p.y)**2;
      if(d<nearest){nearest=d;head=item;}
    }
    if(head)local.position.set(head[0]+116,head[2]-6.8,188-head[1]);
    local.intensity=36*Math.max(0,1-nearest/560);
  }
  const windows=[];
  for(const [kind,mat] of materials){
    if(['display','shop-recess','tower','residential-pane'].includes(kind)||kind.startsWith('atlas')){
      if(!mat.albedoTexture)continue;
      mat.emissiveTexture=mat.albedoTexture;
      windows.push([mat,mat.emissiveColor.clone(),kind==='tower'?.056:kind==='residential-pane'?.15:.76]);
    }
  }
  let attached=true;
  function apply(s){
    dark=!!s.night;
    storm=!!s.storm;
    const image=scene.imageProcessingConfiguration;
    grade(image,s.graded);
    if(s.graded){
      image.contrast=dark?1.015:1.125;
      image.exposure=dark?1.24:1.08;
      image.vignetteWeight=.61;
    }
    image.vignetteEnabled=s.graded;
    scene.shadowsEnabled=s.shadows;
    scene.environmentIntensity=dark?.21:.78;
    scene.fogColor.set(...(dark?[.028,.046,.095]:[.60,.697,.794]));
    scene.fogDensity=dark?.0086:.00445;
    sky.albedoColor.set(...(dark?[.009,.019,.058]:[.86,.93,1.04]));
    light.intensity=dark?.27:5.12;
    light.diffuse.set(...(dark?[.45,.58,1]:[1,.917,.806]));
    fill.intensity=dark?.22:.47;
    fill.groundColor.set(...(dark?[.15,.2,.32]:[.52,.385,.27]));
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
    if(storm){
      light.intensity*=.45;
      scene.fogDensity=dark?.014:.0105;
      if(!dark){
        sky.albedoColor.set(.71,.64,.57);
        scene.fogColor.set(.46,.52,.58);
      }
    }
    ao.totalStrength=1.38;
    shadow.filteringQuality=0;
    post.bloomEnabled=s.bloom;
    post.fxaaEnabled=s.aa;
    fixtures.setEnabled(dark);
    beam.setEnabled(dark);
    local.setEnabled(dark);
    pilot.hero.night(dark);
    for(const [mat,base,k] of windows){
      if(dark)mat.emissiveColor.set(k,k*.88,k*.74);
      else mat.emissiveColor.copyFrom(base);
    }
    set(dark,s.bounce&&!storm);
    update(pilot.drive.state(),0);
  }
  apply(settings);
  return {apply,update};
}
