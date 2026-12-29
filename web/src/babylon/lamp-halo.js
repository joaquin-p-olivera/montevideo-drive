import { Constants, MeshBuilder, RawTexture, StandardMaterial, Texture } from '@babylonjs/core';
import { CityMaterial } from './city-material.js';

// One depth-tested batch shares the actual fixture transforms. Keep the
// optical glow in the lamp plane, so a passing building can hide it.
class FacingLight extends CityMaterial {
  getClassName() {
    return 'BuceoFacingLight';
  }

  chunks(stage) {
    if (stage !== 'vertex') return null;
    return {
      CUSTOM_VERTEX_UPDATE_WORLDPOS: `
        let haloCenter: vec4f = finalWorld[3];
        // Keep distant sources above subpixel size. Fade into the haze.
        let eyeDistance: f32 = distance(scene.vEyePosition.xyz,haloCenter.xyz);
        let glareSize: f32 = (1.+1.65*smoothstep(27.,140.,eyeDistance))*(1.-smoothstep(150.,275.,eyeDistance));
        let haloOffset: vec4f = vec4f(positionUpdated.xy*glareSize,0.,0.);
        let haloShift: vec4f = transpose(scene.view)*haloOffset;
        worldPos = haloCenter + vec4f(haloShift.xyz,0.);
      `,
    };
  }
}

export function lampHalo(scene, transforms) {
  const mesh = MeshBuilder.CreatePlane('Street lamp glow', { size: 3.7 }, scene);
  mesh.isPickable = false;
  mesh.thinInstanceSetBuffer('matrix', transforms, 16, true);
  const n = 64;
  const texels = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) {
    const r = Math.hypot((i % n) + 0.5 - n / 2, Math.floor(i / n) + 0.5 - n / 2) / (n / 2);
    const alpha = Math.max(0, 1 - r) ** 2 / (1 + 95 * r * r);
    texels.set([255, 255, 255, Math.round(255 * alpha)], 4 * i);
  }
  const mat = new StandardMaterial('Street lamp veil', scene);
  mat.diffuseTexture = RawTexture.CreateRGBATexture(
    texels,
    n,
    n,
    scene,
    true,
    false,
    Texture.TRILINEAR_SAMPLINGMODE
  );
  mat.diffuseTexture.hasAlpha = true;
  mat.disableLighting = true;
  mat.useAlphaFromDiffuseTexture = true;
  mat.alphaMode = Constants.ALPHA_ADD;
  mat.disableDepthWrite = true;
  mat.backFaceCulling = false;
  mat.fogEnabled = false;
  mesh.material = mat;
  new FacingLight(mat, 'Face the eye', 172, {}, true, true);
  return (level) => {
    mesh.setEnabled(level > 0.001);
    mat.emissiveColor.set(2.18 * level, 1.08 * level, 0.43 * level);
  };
}
