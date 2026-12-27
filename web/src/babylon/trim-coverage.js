import { CityMaterial } from './city-material.js';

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
    if (stage !== 'fragment') return null;
    return {
      CUSTOM_FRAGMENT_BEFORE_LIGHTS: `
      let trimEye: vec3f = scene.vEyePosition.xyz-fragmentInputs.vPositionW;
      let trimDist: f32 = max(length(trimEye),0.01);
      let trimDir: vec3f = trimEye/trimDist;
      let trimCos: f32 = abs(dot(normalW,trimDir));
      let trimWidth: f32 = uniforms.trimPixels*trimCos/trimDist;
      let trimBlend: f32 = smoothstep(0.90,0.99,normalW.y)*(1.-smoothstep(0.10,0.40,trimCos))*(1.-smoothstep(0.35,1.25,trimWidth));
      normalW=normalize(mix(normalW,vec3f(trimDir.x,0.,trimDir.z),trimBlend));
      `,
    };
  }
}
