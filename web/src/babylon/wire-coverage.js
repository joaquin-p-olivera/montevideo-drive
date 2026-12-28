import { CityMaterial } from './city-material.js';
import { triangles } from './surface-data.js';

// The batcher rotates local Y to the segment axis. Carry that axis in
// the normal stream and the signed side in red, restored before lighting.
export function wireRibbon() {
  const positions = [],
    colors = [],
    normals = [];
  for (const end of [-0.5, 0.5])
    for (const side of [0, 1]) {
      positions.push(0, end, 0);
      colors.push(side, 1, 1);
      normals.push(0, 1, 0);
    }
  return triangles(positions, [0, 1, 2, 2, 1, 3], colors, null, Float32Array.from(normals));
}

export const cableRadius = 0.017;

// At one metre of view depth, half a pixel spans tan(fov/2)/height.
export function wireScale(height, fov) {
  return Math.tan(fov / 2) / Math.max(1, height);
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
        CUSTOM_VERTEX_DEFINITIONS: 'varying cableOffset: f32;',
        CUSTOM_VERTEX_UPDATE_WORLDPOS: `
      let axis: vec3f = vertexOutputs.vNormalW;
      let across: vec3f = cross(axis,scene.vEyePosition.xyz-worldPos.xyz);
      let lateral: vec3f = across/max(length(across),0.00001);
      let side: f32 = colorUpdated.r*2.0-1.0;
      colorUpdated=vec4f(1.0);
      let depthWire: f32 = (scene.viewProjection*worldPos).w;
      let extent: f32 = ${cableRadius}+max(depthWire,0.)*uniforms.wireScale*1.5;
      vertexOutputs.cableOffset=side*extent;
      worldPos+=vec4f(lateral*vertexOutputs.cableOffset,0.);
      vertexOutputs.vPositionW=worldPos.xyz;
      vertexOutputs.vNormalW=cross(lateral,axis);
      `,
      };
    if (stage === 'fragment')
      return {
        CUSTOM_FRAGMENT_DEFINITIONS: 'varying cableOffset: f32;',
        CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR: `
      // Integrate the fraction of each pixel inside the projected cable.
      let d: f32 = fragmentInputs.cableOffset;
      let halfPixel: f32 = max(0.00001,0.5*fwidth(d));
      let overlap: f32 = min(d+halfPixel,${cableRadius})-max(d-halfPixel,-${cableRadius});
      finalColor.a *= clamp(overlap/(2.*halfPixel),0.,1.);
      `,
      };
    return null;
  }
}
