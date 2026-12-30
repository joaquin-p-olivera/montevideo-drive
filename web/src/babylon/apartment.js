import { CityMaterial } from './city-material.js';

// The frontage exporter writes a separate, UV-mapped quad per opening.
// Measure it once in metres, before the floor ring is instanced. The seed
// follows the bay through visibility changes and never uses the draw index.
export function openingMetrics(positions) {
  if (!positions.length || positions.length % 12) throw Error('Expected one quad per apartment window');
  const result = new Float32Array(positions.length);
  for (let j = 0; j < positions.length; j += 12) {
    const x = positions[j],
      y = positions[j + 1],
      z = positions[j + 2];
    const width = Math.hypot(positions[j + 3] - x, positions[j + 5] - z);
    const height = Math.abs(positions[j + 7] - y);
    if (!(width > 0 && height > 0)) throw Error('Invalid apartment opening');
    const seed = Math.sin(x * 3.57 + z * 7.31 + y * 0.47) * 653.17;
    for (let k = j; k < j + 12; k += 3) result.set([width, height, seed - Math.floor(seed)], k);
  }
  return result;
}

// Intersect a transmitted ray with a shallow interior box. The room layouts
// are illustrative. Existing balcony slabs, rails and drapes still occlude it.
export class Apartment extends CityMaterial {
  constructor(material) {
    super(material, 'Apartment depth', 183, {}, true, true);
    this.lamps = 0;
  }
  getClassName() {
    return 'BuceoApartment';
  }
  getAttributes(list) {
    list.push('openingSize');
  }
  getUniforms() {
    return { ubo: [{ name: 'roomLight', size: 2, type: 'vec2' }] };
  }
  bindForSubMesh(buffer, scene) {
    buffer.updateFloat2('roomLight', scene.environmentIntensity, this.lamps);
  }
  chunks(stage) {
    if (stage === 'vertex')
      return {
        CUSTOM_VERTEX_DEFINITIONS: 'attribute openingSize: vec3f;\nvarying roomProfile: vec4f;',
        CUSTOM_VERTEX_MAIN_END: `
        let bayData: vec3f = vertexInputs.openingSize;
        let floorSalt: f32 = floor(finalWorld[3].y * 1.5 + .5);
        let shadePair: vec2f = fract((floorSalt + bayData.z * 31.7) * vec2f(.61803,.3618));
        vertexOutputs.roomProfile = vec4f(bayData.xy, shadePair);
      `,
      };
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: 'varying roomProfile: vec4f;',
      CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: `
#ifdef ALBEDO
{
  let opening: vec4f = fragmentInputs.roomProfile;
  let uvRoom: vec2f = fragmentInputs.vAlbedoUV;
  let nRoom: vec3f = geometricNormalW;
  let grazingRoom: f32 = max(.08,abs(dot(nRoom,viewDirectionW)));
  let rayRoom: vec2f = vec2f(-dot(vec2f(nRoom.z,-nRoom.x),viewDirectionW.xz),viewDirectionW.y) / (opening.xy * grazingRoom);
  let exitRoom: vec2f = mix(uvRoom,1.-uvRoom,step(vec2f(0.),rayRoom)) / max(abs(rayRoom),vec2f(.0001));
  let roomDepth: f32 = 1.85 + 1.4*opening.z;
  let travel: f32 = min(roomDepth,min(exitRoom.x,exitRoom.y));
  let hit: vec2f = uvRoom + rayRoom*travel;
  let side: f32 = 1.-smoothstep(.0,.17,roomDepth-travel);
  let cornice: f32 = smoothstep(.0,.12,travel);
  let lintel: f32 = smoothstep(0.,.18,min(uvRoom.y,min(uvRoom.x,1.-uvRoom.x)));
  let shadeWidth: f32 = max(.003,min(.15,fwidth(uvRoom.y)));
  let drop: f32 = .04 + .84 * smoothstep(.44,.99,opening.w);
  let blind: f32 = 1.-smoothstep(drop-shadeWidth,drop+shadeWidth,uvRoom.y);
  let weave: f32 = cos(uvRoom.y*221.) * (1.-smoothstep(.004,.017,shadeWidth));
  let cloth: vec3f = mix(vec3f(.36,.32,.265),vec3f(.59,.62,.59),opening.z) * (.96+.105*weave);
  let innerWall: vec3f = mix(vec3f(.18,.154,.125),vec3f(.145,.18,.205),opening.w);
  let ceiling: f32 = 1.-smoothstep(.0,.038,hit.y);
  let inset: f32 = smoothstep(.03,.12,hit.x)*(1.-smoothstep(.83,.93,hit.x))*smoothstep(.12,.19,hit.y);
  let plaster: vec3f = innerWall*(.55+.45*cornice)*(.91+.33*ceiling-.55*inset*side);
  let roomDay: f32 = uniforms.roomLight.x;
  let inhabited: f32 = smoothstep(.56,.63,opening.z)*uniforms.roomLight.y;
  let tungsten: vec3f = mix(vec3f(1.,.52,.22),vec3f(.88,.81,.65),step(.71,opening.w));
  let furnishing: vec3f = mix(plaster,cloth,blind);
  let daylight: vec3f = furnishing * roomDay * (.22+.73*opening.z);
  let pool: f32 = 1.-smoothstep(.04,.46,length(vec2f(hit.x-.42,travel/roomDepth-.55)));
  let occupied: vec3f = tungsten * inhabited * (furnishing*(1.2+1.85*pool)+vec3f(.72*ceiling*pool));
  finalDiffuse = (daylight+occupied)*(.52+.48*lintel)+.17*finalDiffuse;
  #ifdef REFLECTION
  finalIrradiance *= .14;
  finalRadianceScaled *= .38;
  #endif
}
#endif`,
    };
  }
}

// Thin instancing repeats both the slab scan and its light atlas exactly.
// Resample the existing aggregate at two physical scales across the whole
// elevation, leaving the authored soffit occlusion and slab normals intact.
export class MineralFinish extends CityMaterial {
  getClassName() {
    return 'BuceoMineralFinish';
  }
  chunks(stage) {
    if (stage !== 'fragment') return null;
    return {
      CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: `
#ifdef ALBEDO
{
  let pointST: vec3f = fragmentInputs.vPositionW;
  let planeST: vec2f = vec2f(dot(pointST.xz,vec2f(geometricNormalW.z,-geometricNormalW.x)),pointST.y);
  let scanST: vec3f = textureSample(albedoSampler,albedoSamplerSampler,planeST*vec2f(.106,.08)).rgb;
  let washST: f32 = textureSample(albedoSampler,albedoSamplerSampler,planeST*vec2f(.71,.085)).g;
  let streakST: f32 = 1.-smoothstep(.22,.47,washST);
  let verticalST: f32 = 1.-smoothstep(.13,.84,abs(geometricNormalW.y));
  let gainST: vec3f = clamp(.41+1.28*scanST-.21*streakST,vec3f(.54),vec3f(1.22));
  let patinaST: vec3f = mix(vec3f(1.),gainST,verticalST);
  finalDiffuse *= patinaST;
  #ifdef REFLECTION
    finalIrradiance *= patinaST;
  #endif
}
#endif`,
    };
  }
}
