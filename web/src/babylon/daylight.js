import {Color3, ColorCurves, HemisphericLight, SSAO2RenderingPipeline, Vector3} from '@babylonjs/core';

// Restrict the high resolution shadow area to the shop and the car. Reuse
// the same depth texture during the orbit, all casters and the sun are fixed.
export function daylight(scene,camera,light,shadow,integral=false){
  light.shadowFrustumSize=36;
  light.intensity=4.35;
  light.diffuse.set(1,.955,.91);
  shadow.normalBias=.009;
  shadow.bias=.000075;
  const fill=new HemisphericLight('Diffuse sky',new Vector3(-.1,1,-.18),scene);
  fill.intensity=.53;
  fill.diffuse=new Color3(.78,.87,1);
  fill.groundColor=new Color3(.47,.406,.35);
  fill.specular.set(0,0,0);
  scene.environmentIntensity=.76;
  const ao=new SSAO2RenderingPipeline('Contact',scene,{ssaoRatio:integral?1:.65,blurRatio:1},[camera]);
  ao.radius=.67;
  ao.totalStrength=1.14;
  ao.base=.045;
  ao.samples=integral?24:16;
  if(integral){
    ao.expensiveBlur=true;
    ao.radius=.86;
    ao.bilateralSamples=12;
  }
  ao.maxZ=42;
  ao.minZAspect=.09;
  return ao;
}

export function grade(pipe,enabled){
  const curves=new ColorCurves();
  curves.shadowsHue=210;
  curves.shadowsDensity=18;
  curves.shadowsExposure=6;
  curves.highlightsHue=39;
  curves.highlightsDensity=13;
  curves.highlightsExposure=-14;
  curves.globalSaturation=-6;
  pipe.colorCurves=curves;
  pipe.colorCurvesEnabled=enabled;
  pipe.exposure=enabled?1.06:1;
  pipe.contrast=enabled?1.08:1;
}
