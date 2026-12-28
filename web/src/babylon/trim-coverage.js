import { CityMaterial } from './city-material.js';

// Unit boxes from the facade survey. Keep flat panels, horizontal rails
// and sloped supports on their original shading path (sentinel 1).
export function postWidth(m) {
  if (m[5] < 0.3 || Math.abs(m[4]) + Math.abs(m[6]) > 0.001) return 1;
  const width = Math.max(Math.hypot(m[0], m[2]), Math.hypot(m[8], m[10]));
  return width > 0 && width <= 0.1 ? width : 1;
}

// The upper face of a fence rail is only 52 mm deep. At street level it
// often projects to a fraction of a pixel and flashes sky light at grazing
// angles. Transition to a vertical shading normal while it is unresolved.
// Leave the actual silhouette, depth, shadow caster and collision unchanged.
export class TrimCoverage extends CityMaterial {
  constructor(material) {
    super(material, 'Trim coverage', 186, {}, true, true);
  }
  getClassName() {
    return 'TrimCoverage';
  }
  getUniforms() {
    return { ubo: [{ name: 'trimPixels', size: 1, type: 'float' }] };
  }
  bindForSubMesh(buffer, scene, engine) {
    buffer.updateFloat(
      'trimPixels',
      (0.052 * engine.getRenderHeight()) / (2 * Math.tan(scene.activeCamera.fov / 2))
    );
  }
  chunks(stage) {
    if (stage === 'vertex')
      return {
        CUSTOM_VERTEX_DEFINITIONS: 'varying trimPost: f32;',
        CUSTOM_VERTEX_UPDATE_WORLDPOS: `
      vertexOutputs.trimPost=1.;
      #ifdef VERTEXCOLOR
      vertexOutputs.trimPost=colorUpdated.a;
      colorUpdated.a=1.;
      #endif
      `,
      };
    if (stage !== 'fragment') return null;
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: 'varying trimPost: f32;',
      CUSTOM_FRAGMENT_BEFORE_LIGHTS: `
      let trimEye: vec3f = scene.vEyePosition.xyz-fragmentInputs.vPositionW;
      let trimDist: f32 = max(length(trimEye),0.01);
      let trimDir: vec3f = trimEye/trimDist;
      let trimCos: f32 = abs(dot(normalW,trimDir));
      let trimWidth: f32 = uniforms.trimPixels*trimCos/trimDist;
      let trimBlend: f32 = smoothstep(0.90,0.99,normalW.y)*(1.-smoothstep(0.10,0.40,trimCos))*(1.-smoothstep(0.35,1.25,trimWidth));
      // A grazing side of a narrow upright can catch the sun for one
      // sample while its front stays in shade. As that face falls below
      // a pixel, use the normal of the adjacent face towards the viewer.
      let postPixels: f32 = trimWidth*fragmentInputs.trimPost/0.052;
      let upright: f32 = (1.-step(0.5,fragmentInputs.trimPost))*(1.-smoothstep(0.05,0.25,abs(normalW.y)));
      let sideBlend: f32 = upright*(1.-smoothstep(0.34,0.68,trimCos))*(1.-smoothstep(0.45,1.45,postPixels));
      let adjacent: vec3f = vec3f(-normalW.z,0.,normalW.x);
      let facing: vec3f = adjacent*(2.*step(0.,dot(adjacent,trimDir))-1.);
      normalW=normalize(mix(mix(normalW,facing,sideBlend),vec3f(trimDir.x,0.,trimDir.z),trimBlend));
      `,
    };
  }
}

// Axis-aligned in the local vertical, with a long horizontal run. Exclude
// ramps, slabs, end blocks and panels. The survey boxes are one metre high
// before their instance transform, with Y in [-0.5, 0.5].
export function railHeight(m) {
  const h = m[5];
  if (!(h > 0 && h <= 0.09) || Math.abs(m[4]) + Math.abs(m[6]) + Math.abs(m[1]) + Math.abs(m[9]) > 0.001)
    return 0;
  const across = Math.hypot(m[0], m[2]);
  const along = Math.hypot(m[8], m[10]);
  const depth = Math.min(across, along);
  return depth > 0 && depth <= 0.26 && Math.max(across, along) >= 0.6 ? h : 0;
}

// The box's side faces get a guard band only in the colour pass. Preserve
// the surveyed caps and let opaque geometry occlude the strip normally.
export class RailCoverage extends TrimCoverage {
  getClassName() {
    return 'RailCoverage';
  }
  chunks(stage) {
    const code = super.chunks(stage);
    const varying = 'varying railExtent: vec2f;';
    if (stage === 'vertex')
      return {
        CUSTOM_VERTEX_DEFINITIONS: code.CUSTOM_VERTEX_DEFINITIONS + varying,
        CUSTOM_VERTEX_UPDATE_WORLDPOS: `
        vertexOutputs.trimPost=1.;
        let edgeY: f32 = colorUpdated.a-0.5;
        colorUpdated.a=1.;
        let sideFace: f32 = 1.-step(0.5,abs(vertexOutputs.vNormalW.y));
        let depthRail: f32 = max((scene.viewProjection*worldPos).w,0.);
        let guardY: f32 = sideFace*sign(edgeY)*0.75*depthRail*0.052/max(0.001,uniforms.trimPixels);
        vertexOutputs.railExtent=vec2f(edgeY+guardY,abs(edgeY));
        worldPos.y+=guardY;
        `,
      };
    if (stage !== 'fragment') return null;
    return {
      ...code,
      CUSTOM_FRAGMENT_DEFINITIONS: code.CUSTOM_FRAGMENT_DEFINITIONS + varying,
      CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR: `
      let edgeRail: vec2f = fragmentInputs.railExtent;
      let rRail: f32 = max(0.000001,0.5*fwidth(edgeRail.x));
      let visibleRail: f32 = min(edgeRail.x+rRail,edgeRail.y)-max(edgeRail.x-rRail,-edgeRail.y);
      finalColor.a *= select(clamp(visibleRail/(2.*rRail),0.,1.),1.,abs(fragmentInputs.vNormalW.y)>0.5);
      `,
    };
  }
}
