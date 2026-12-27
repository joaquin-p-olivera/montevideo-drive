import { Color3, ColorCurves, HemisphericLight, SSAO2RenderingPipeline, Vector3 } from '@babylonjs/core';

// Restrict the high resolution shadow area to the shop and the car. Reuse
// the same depth texture during the orbit, all casters and the sun are fixed.
export function daylight(scene, camera, light, shadow, integral = false, play = false) {
  light.shadowFrustumSize = 36;
  light.intensity = 4.35;
  light.diffuse.set(1, 0.955, 0.91);
  shadow.normalBias = 0.009;
  shadow.bias = 0.000075;
  const fill = new HemisphericLight('Diffuse sky', new Vector3(-0.1, 1, -0.18), scene);
  fill.intensity = 0.53;
  fill.diffuse = new Color3(0.78, 0.87, 1);
  fill.groundColor = new Color3(0.47, 0.406, 0.35);
  fill.specular.set(0, 0, 0);
  scene.environmentIntensity = 0.76;
  const ao = new SSAO2RenderingPipeline(
    'Contact',
    scene,
    { ssaoRatio: play ? 0.625 : integral ? 0.8 : 0.65, blurRatio: 1 },
    [camera]
  );
  ao.radius = 0.67;
  ao.totalStrength = 1.14;
  ao.base = 0.045;
  ao.samples = 16;
  if (integral) {
    ao.expensiveBlur = true;
    // Keep the contact kernel local to sills, tyres and slab edges.
    ao.radius = 0.56;
    ao.base = 0.025;
    // Only reduce the occlusion field, never the scene or final composite.
    ao.bilateralSamples = play ? 8 : 10;
  }
  ao.maxZ = integral ? 55 : 42;
  ao.minZAspect = 0.09;
  return ao;
}

export function grade(pipe, enabled) {
  const curves = new ColorCurves();
  curves.shadowsHue = 210;
  curves.shadowsDensity = 18;
  curves.shadowsExposure = 6;
  curves.highlightsHue = 39;
  curves.highlightsDensity = 13;
  curves.highlightsExposure = -14;
  curves.globalSaturation = -6;
  pipe.colorCurves = curves;
  pipe.colorCurvesEnabled = enabled;
  pipe.exposure = enabled ? 1.06 : 1;
  pipe.contrast = enabled ? 1.08 : 1;
}
