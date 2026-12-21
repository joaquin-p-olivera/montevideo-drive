// Reuse the measured, metre-mapped Poly Haven samples and the pavement
// masks already fetched by the base shaders. All adjustments happen in
// linear light, before the BRDF. No new textures or render passes.
const streets = new Map([
  // Mean green channel of the decoded 1k maps, before material tint.
  ['road', 0.111],
  ['road_concrete', 0.236],
  ['sidewalk', 0.102],
]);

function paving(kind) {
  const walk = kind === 'sidewalk';
  const concrete = kind === 'road_concrete';
  return /* glsl */ `
    {
      // Split the aggregate and the broad drainage pattern. Retain the
      // metre-scale change in tone when the stone is smaller than a pixel.
      float dry = (1.-studyNight)*(1.-uWet*.84);
      float minerals = clamp(sampledDiffuseColor.g/${streets.get(kind)}-1.,-.56,.55);
      float scaleMask = 1.-smoothstep(.06,.32,footprint);
      float pores = minerals*scaleMask;
      float low = 1.-smoothstep(.26,.68,pool+.16*pavingPatch);
      ${
        walk
          ? `
        // Each batch of pavers ages together. Anchor to the existing
        // 30.8 cm grid and keep the surveyed boardwalk colours.
        float lotTone = aggregateHash(floor(cell/vec2(5.,4.)))-.5;
        float slab = lotTone*(1.-smoothstep(.16,.48,footprint));
        float load = dry*(1.-.78*step(.5,vRambla));
        float soil = low*(.28+.44*groove+.28*dust);
        vec3 gain = vec3(.96,.946,.927)+.38*pores+.28*slab
                    -soil*vec3(.27,.31,.37);
        diffuseColor.rgb *= mix(vec3(1.),clamp(gain,.48,1.3),load);
        roughnessFactor = mix(roughnessFactor,clamp(.84+.12*slab-.14*pores-.11*soil,.63,.96),.68*load);
        relief += load*.0017*pores;
      `
          : `
        // Pressure polishes aggregate while rubber lowers reflectance.
        // Follow the per-lane tyre traces, keeping contrast on the worn
        // concrete even where the high-frequency normal has mipmapped out.
        float trafficWear = smoothstep(.02,.73,track)*(1.-.75*binder);
        float exposed = clamp(.55+.8*pavingPatch-.49*low,0.,1.)*(1.-trafficWear);
        float matrix = ${concrete ? '.76' : '.88'}+.18*exposed-.215*trafficWear-.085*low;
        vec3 gain = vec3(matrix)+pores*${concrete ? '.45' : '.29'}
                    +vec3(.067,.019,-.055)*exposed;
        diffuseColor.rgb *= mix(vec3(1.),clamp(gain,.43,1.28),dry);
        float matte = .85+.06*exposed-.16*trafficWear-.095*low-.1*pores-.13*tar;
        roughnessFactor = mix(roughnessFactor,clamp(matte,.53,.96),.65*dry);
        relief += dry*(.0018*pores-.001*trafficWear);
      `
      }
    }
  `;
}

// Each wall family has its own identification of opaque mineral surfaces.
// Leave the glazing, interior lighting, painted metal and signage alone.
function masonry(mesh) {
  const a = mesh.geometry.attributes;
  if (a.aStyle && a.aInfo && a.aU)
    return ['facade', 'vRel', 'facadeWall*smoothstep(.59,.76,roughnessFactor)'];
  if (a.finishData) return ['exterior', 'vFinish.y', 'float(finish==1. || finish==2. || finish==5.)'];
  if (mesh.userData.panel === 'panel' && mesh.userData.panelLayers) {
    const layer = mesh.userData.panelLayers.indexOf('plaster');
    return ['panels' + layer, '-vUv.y', `float(concrete || brick || panelUV.z==${layer}.)`];
  }
  return null;
}

function wall(height, mask) {
  return /* glsl */ `
    {
      vec3 pos = cameraPosition-vViewPosition*mat3(viewMatrix);
      float rangeM = length(vViewPosition);
      float load = (${mask})*(1.-studyNight)*(1.-smoothstep(55.,150.,rangeM));
      // World anchoring keeps runoff continuous across instanced piers
      // and lintels, including faces rotated relative to the street.
      float h = max(0.,${height});
      float wash = wallPatchAt(pos.xz*.7+pos.y*vec2(.13,-.12));
      float trail = wallPatchAt(pos.xz*5.6+pos.y*vec2(.095,.038));
      float soot = smoothstep(.43,.89,wash+.33*(trail-.5));
      float splash = 1.-smoothstep(.08,.73+1.36*wash,h);
      float grain = 0.;
      #ifdef MINERAL_SCAN
        // Read the gravel scan across a long vertical span, independent of
        // the wall's regular brick or plaster pattern. Filter with mips.
        vec2 streakUV = vec2(dot(pos.xz,vec2(.73,.49)),pos.y*.091+pos.x*.04);
        grain = clamp(texture2D(mineralScan,streakUV).g/.236-1.,-.46,.46);
      #endif
      float lightness = dot(diffuseColor.rgb,vec3(.2126,.7152,.0722));
      float chalk = smoothstep(.23,.8,lightness);
      vec3 gain = vec3(.982-.186*chalk+.35*grain)
                -vec3(.146,.17,.199)*soot-vec3(.205,.232,.263)*splash;
      diffuseColor.rgb *= mix(vec3(1.),gain,load);
      roughnessFactor = mix(roughnessFactor,clamp(.87-.15*grain-.09*soot-.13*wallWet,.62,.98),load*.62);
    }
  `;
}

// The surveyed shop piers are separate from the general wall batches.
// Solano's columns use 2.66 repeats at full height, the opposite shop
// uses a 1.8 m plaster repeat. Stop at the measured canopy and plinth.
function shopPier(column) {
  const mean = column ? 0.236 : 0.103;
  return /* glsl */ `
    {
      float load = (1.-studyNight)*(1.-smoothstep(30.,90.,length(vViewPosition)));
      float level = clamp(${column ? 'vMapUv.y/2.66' : '(1.8*vMapUv.y-.425)/2.47'},0.,1.);
      float grain = clamp((sampledDiffuseColor.g/${mean}-1.)*${column ? '1.' : '5.'},-.55,.55);
      float toe = 1.-smoothstep(.0,.21+.085*grain,level);
      float cap = smoothstep(.71+.064*grain,1.,level);
      vec3 shade = vec3(.92+.33*grain-.27*cap)-vec3(.26,.3,.35)*toe;
      diffuseColor.rgb *= mix(vec3(1.),shade,load);
      roughnessFactor = mix(roughnessFactor,clamp(.86-.14*grain-.06*toe,.65,.96),load);
    }
  `;
}

export async function materialStudy({ scene, night }) {
  const installed = new Set();
  scene.traverse((mesh) => {
    const m = mesh.material;
    if (!mesh.isMesh || !m?.isMeshStandardMaterial || installed.has(m)) return;
    const street = m.userData.pavement && streets.has(mesh.name);
    const column = mesh.name === 'Farmashop columns';
    const pier =
      m.map &&
      (column || (mesh.parent?.name === 'Rivera lab · exterior finishes' && m.normalMap && !m.roughnessMap));
    const family = street || pier ? null : masonry(mesh);
    if (!street && !pier && !family) return;
    installed.add(m);
    const previous = m.onBeforeCompile;
    const key = m.customProgramCacheKey();
    const code = street ? paving(mesh.name) : pier ? shopPier(column) : wall(family[1], family[2]);
    const kind = street ? mesh.name : pier ? 'pier' + column : family[0];
    m.customProgramCacheKey = () => key + '|study:' + kind;
    m.onBeforeCompile = (shader, renderer) => {
      previous.call(m, shader, renderer);
      shader.uniforms.studyNight = night;
      const anchor = '#include <normal_fragment_begin>';
      shader.fragmentShader =
        'uniform float studyNight;\n' + shader.fragmentShader.replace(anchor, code + '\n' + anchor);
    };
    m.needsUpdate = true;
  });
}
