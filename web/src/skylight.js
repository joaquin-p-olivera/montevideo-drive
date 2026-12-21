// White balance of the sky light. The sun is white, but the sky environment (three's Sky, through PMREM) and the
// hemisphere light are strongly blue, and no camera white balance follows: foliage rendered mint (105,143,118 sRGB
// against 80,95,68 in the Mapillary frames), paving lilac. A camera balances daylight toward the sun; here the
// image-based sky light of every standard material is tinted toward neutral instead (diffuse and specular).
import * as THREE from 'three';

export const SKY_BALANCE = new THREE.Vector3(1.0, 0.84, 0.64);

const chunk = THREE.ShaderChunk.lights_fragment_maps;
if (!chunk.includes('SKY_BALANCE')) {
  const k = SKY_BALANCE.toArray()
    .map((v) => v.toFixed(3))
    .join(', ');
  THREE.ShaderChunk.lights_fragment_maps = `${chunk}
  // SKY_BALANCE (skylight.js)
  iblIrradiance *= vec3(${k});
  radiance *= vec3(${k});
`;
}
