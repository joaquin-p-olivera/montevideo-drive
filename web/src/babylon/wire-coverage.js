import { CityMaterial } from './city-material.js';

export const cableRadius = 0.017;

// At one metre of view depth, half a pixel spans tan(fov/2)/height.
// The pentagonal section can lose up to 19% of its projected radius.
export function wireScale(height, fov) {
  return (1.65 * Math.tan(fov / 2)) / Math.max(1, height);
}

export class WireCoverage extends CityMaterial {
  constructor(material) {
    super(material, 'Rivera cable coverage', 185, {}, true, true);
  }
  getClassName() {
    return 'WireCoverage';
  }
  getUniforms() {
    return { ubo: [{ name: 'wireScale', size: 1, type: 'float' }] };
  }
  bindForSubMesh(buffer, scene, engine) {
    buffer.updateFloat('wireScale', wireScale(engine.getRenderHeight(), scene.activeCamera.fov));
  }
  chunks(stage) {
    if (stage === 'vertex')
      return {
        CUSTOM_VERTEX_UPDATE_WORLDPOS: `
      let wireDepth: f32 = (scene.viewProjection*worldPos).w;
      let expandWire: f32 = max(0.,wireDepth*uniforms.wireScale-${cableRadius});
      worldPos += vec4f(vertexOutputs.vNormalW*expandWire,0.);
      `,
      };
    if (stage === 'fragment')
      return {
        CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR: `
      // Conserve the apparent area of a narrow cable as the footprint widens.
      let cableDepth: f32 = (scene.viewProjection*vec4f(fragmentInputs.vPositionW,1.)).w;
      let wireCoverage: f32 = ${cableRadius}/max(${cableRadius},cableDepth*uniforms.wireScale);
      finalColor.a *= wireCoverage;
      `,
      };
    return null;
  }
}
