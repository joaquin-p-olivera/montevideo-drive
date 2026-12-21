// Aerial perspective for every material: exponential fog with height falloff (denser near the ground and over the
// sea) whose color warms toward the sun. Replaces three.js' fog chunks; shared uniforms are attached per material.
import * as THREE from 'three';

export const fogUniforms = {
  uFogSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uFogSunColor: { value: new THREE.Color(1, 0.85, 0.7) },
  uMarineHaze: { value: 0 },
  uFogHeight: { value: 90 },
};

THREE.ShaderChunk.fog_pars_vertex = `#ifdef USE_FOG
  varying float vFogDepth;
  varying vec3 vFogWorld;
#endif`;

THREE.ShaderChunk.fog_vertex = `#ifdef USE_FOG
  vFogDepth = - mvPosition.z;
  vFogWorld = transpose(mat3(viewMatrix)) * (mvPosition.xyz - viewMatrix[3].xyz);
#endif`;

THREE.ShaderChunk.fog_pars_fragment = `#ifdef USE_FOG
  uniform vec3 fogColor;
  varying float vFogDepth;
  varying vec3 vFogWorld;
  uniform vec3 uFogSunDir;
  uniform vec3 uFogSunColor;
  uniform float uMarineHaze;
  uniform float uFogHeight;
  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear;
    uniform float fogFar;
  #endif
#endif`;

THREE.ShaderChunk.fog_fragment = `#ifdef USE_FOG
  {
    vec3 fv = vFogWorld - cameraPosition;
    float fd = max(length(fv), 1e-3);
    vec3 fdir = fv / fd;
    float H = uFogHeight > 1.0 ? uFogHeight : 90.0;
    float y0 = max(cameraPosition.y, 0.0);
    float dy = fv.y;
    // average of exp(-y/H) along the ray (analytic), so haze thins with altitude
    float avgDensity = abs(dy) > 0.05 ? H * (exp(-y0 / H) - exp(-max(y0 + dy, 0.0) / H)) / dy : exp(-y0 / H);
    #ifdef FOG_EXP2
      float fogFactor = 1.0 - exp(-fogDensity * fd * clamp(avgDensity, 0.0, 1.0) * 1.6);
    #else
      float fogFactor = smoothstep(fogNear, fogFar, vFogDepth);
    #endif
    // Low coastal haze. Fade it out above the roof line and leave
    // the foreground free of the blue cast on local streets.
    // Ease in optical depth beyond the first row of buildings. Preserve
    // the coastal horizon and the low-contrast veil at long distance.
    fogFactor*=mix(.40,1.,smoothstep(5.,142.,fd));
    float marine=uMarineHaze*smoothstep(70.,470.,fd)
      *exp(-.026*max(0.,.5*(cameraPosition.y+vFogWorld.y)));
    fogFactor+=marine*(1.-fogFactor);
    float sunAmt = pow(max(dot(fdir, uFogSunDir), 0.0), 8.0);
    // Shorter wavelengths dominate along the clear, anti-solar
    // horizon. Keep nearby colours and the existing night palette.
    float air=smoothstep(65.,395.,fd)*smoothstep(.0,.27,uFogSunDir.y);
    float lowAir=air*clamp(avgDensity,0.,1.);
    vec3 distanceTint=fogColor*mix(vec3(1.),vec3(.84,.95,1.08),air*(1.-sunAmt));
    vec3 fc = mix(distanceTint,uFogSunColor,sunAmt*(.55+.19*lowAir));
    fogFactor+=lowAir*(1.-fogFactor)*(.065+.11*sunAmt);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, fc, clamp(fogFactor, 0.0, 1.0));
  }
#endif`;

// Attach the shared fog uniforms to every material in the scene (keeps any existing onBeforeCompile).
export function attachFog(scene) {
  const seen = new Set();
  scene.traverse((o) => {
    const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of mats) {
      if (seen.has(m) || !m.fog) continue;
      seen.add(m);
      const prev = m.onBeforeCompile;
      const prevKey = prev ? prev.toString() : '';
      const hadKey =
        m.customProgramCacheKey !== THREE.Material.prototype.customProgramCacheKey
          ? m.customProgramCacheKey.bind(m)
          : null;
      m.onBeforeCompile = (shader, renderer) => {
        if (prev) prev.call(m, shader, renderer);
        Object.assign(shader.uniforms, fogUniforms);
      };
      m.customProgramCacheKey = () => (hadKey ? hadKey() : prevKey) + '|aerial-fog';
      m.needsUpdate = true;
    }
  });
}
