import { CityMaterial } from './city-material.js';

// Unit boxes from the facade survey. Keep flat panels, horizontal rails
// and sloped supports on their original shading path (sentinel 1).
export function postWidth(m, x = 1, z = 1) {
  if (m[5] < 0.3 || Math.abs(m[4]) + Math.abs(m[6]) > 0.001) return 1;
  const width = Math.max(x * Math.hypot(m[0], m[2]), z * Math.hypot(m[8], m[10]));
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
