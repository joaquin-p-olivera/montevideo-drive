import * as THREE from 'three';

export const climates = {
  clear: { cloud: 0.44, density: 0.67, sun: 1, fill: 0, haze: 1, rain: 0 },
  cloudy: { cloud: 0.97, density: 2.1, sun: 0.065, fill: 1.54, haze: 2.4, rain: 0 },
  wet: { cloud: 0.68, density: 1.1, sun: 0.61, fill: 0.45, haze: 1.54, rain: 1 },
};

// Estimate direct sun visibility from the city height grid. Avoid a
// synchronous framebuffer read and adapt more slowly entering shade.
export function exposure(ground, eye, sun, dt, previous) {
  // Average visibility, not heights. A single sun ray switches between
  // full shade and full sun at a grid edge. Flank it by two nearby rays.
  const horizontal = Math.hypot(sun.z, sun.x);
  const dx = horizontal > 1e-4 ? sun.z / horizontal : 1;
  const dz = horizontal > 1e-4 ? -sun.x / horizontal : 0;
  let blocked = 0;
  for (let ray = -1; ray <= 1; ray++) {
    let shade = 0;
    for (let d = 2; d <= 60 && shade < 1; d += 2) {
      const lateral = ray * (0.86 + 0.025 * d);
      const h = ground.roofAt(eye.x + d * sun.x + dx * lateral, -eye.z - d * sun.z - dz * lateral);
      shade = Math.max(shade, THREE.MathUtils.smoothstep(h - eye.y - d * sun.y, 0, 3));
    }
    blocked += shade * (ray === 0 ? 0.5 : 0.25);
  }
  const goal = 1 + 0.32 * blocked;
  return THREE.MathUtils.damp(previous, goal, goal > previous ? 1.7 : 4, dt);
}

// Display-space film curve. Preserve neutral midtones, cool deep shade,
// and roll off bright plaster without clipping its warm highlights.
export function filmLUT() {
  const n = 17,
    pixels = new Uint8Array(n ** 3 * 4);
  let i = 0;
  for (let b = 0; b < n; b++)
    for (let g = 0; g < n; g++)
      for (let r = 0; r < n; r++) {
        const rgb = [r / 16, g / 16, b / 16];
        const l = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
        const tone = THREE.MathUtils.smoothstep(l, 0.19, 0.83);
        for (const [k, x] of rgb.entries()) {
          const y = x + 0.42 * x * (1 - x) * (2 * x - 1);
          const tint = THREE.MathUtils.lerp([-0.028, 0.002, 0.038][k], [0.028, 0.006, -0.025][k], tone);
          pixels[i++] = Math.round(255 * THREE.MathUtils.clamp(y + tint * 4 * l * (1 - l), 0, 1));
        }
        pixels[i++] = 255;
      }
  const lut = new THREE.Data3DTexture(pixels, n, n, n);
  lut.minFilter = lut.magFilter = THREE.LinearFilter;
  lut.needsUpdate = true;
  return lut;
}

// Use the same density field for Ultra's dome and the reflected sky. Keep
// Three's scattering and solar disc, shaping only the projected cloud layer.
export function coastalSky(sky) {
  const mat = sky.material;
  mat.fragmentShader = mat.fragmentShader
    .replace(
      'p = p * 2.0 + drift;',
      `
      // Rotate successive octaves so the lobes do not align with the grid.
      p = mat2(1.62,1.22,-1.22,1.62) * p + drift;
    `
    )
    .replace(
      'float cloudNoise = clamp( fbm( cloudUV * 1000.0, evolve ) * 0.7 + 0.5, 0.0, 1.0 );',
      `
      vec2 bank = cloudUV*1000.;
      float mass = fbm(bank,evolve);
      // Break up the silhouette, fading fine detail in the distant haze.
      float detail = smoothstep(.09,.36,direction.y);
      float footprint=length(fwidth(bank));
      detail*=1.-smoothstep(.018,.085,footprint);
      float wisps = noise(bank*16. + evolve*.7);
      float cloudNoise = clamp(.50+.62*mass+detail*.105*wisps,0.,1.);
    `
    )
    .replace(
      'vec3 cloudColor = skyAmbient + sunColor * shade;',
      `
      // The sun-facing rim sees more light than the dense underside.
      // Sample the sunward column at two depths. Longer shadows
      // between lobes at sunset, shorter ones around noon.
      vec2 sunward=vSunDirection.xz*(.47-.31*dayFactor*vSunDirection.y);
      float slope = noise(bank+sunward)-noise(bank);
      float overhang=smoothstep(.09,.65,slope+.27*depth);
      float core = smoothstep(.04,.55,depth+.26*slope);
      float relief = clamp(.81-.48*core-.74*slope,.24,1.);
      vec3 cloudColor = skyAmbient*mix(vec3(.83,.88,.98),vec3(.37,.44,.56),core)
                      + sunColor * shade * relief*(1.-.42*overhang);
      // High, wind-sheared streaks behind the lower cumulus. Use the
      // existing sky radiance so the PMREM and visible sky agree.
      vec2 shear=mat2(.82,-.57,.57,.82)*bank;
      float veil=noise(shear*vec2(.67,5.)+mass*.52+evolve*.3);
      float cirrus=.17*detail*smoothstep(.09,.63,veil+.26*wisps)
                   *(1.-smoothstep(.59,.93,cloudCoverage));
      texColor=mix(texColor,(skyAmbient+sunColor*.58)*dayFactor,cirrus);
    `
    );
}
