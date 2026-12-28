import { CityMaterial } from './city-material.js';
import { relief } from './survey-finish.js';
import { towerLights } from './facade-atlas.js';
// Integral-only surface response. Texture inputs are the CC0 scans already
// credited in public/textures/CREDITS.md. Keep roughness in linear space.
export const panelTextures = new WeakMap();

export function finishFacade(mat, kind, texture, image) {
  if (kind.startsWith('panel-')) {
    const layers = panelTextures.get(image);
    if (!layers) return;
    mat.bumpTexture = texture(layers.normal);
    mat.bumpTexture.gammaSpace = false;
    mat.invertNormalMapY = true;
    mat.metallicTexture = texture(layers.orm);
    mat.metallicTexture.gammaSpace = false;
    mat.useRoughnessFromMetallicTextureAlpha = false;
    mat.useRoughnessFromMetallicTextureGreen = true;
    mat.useMetallnessFromMetallicTextureBlue = true;
    mat.useAmbientOcclusionFromMetallicTextureRed = true;
    mat.metallic = mat.roughness = 1;
    return;
  }
  if (kind === 'folded-sheet') {
    mat.roughness = 0.71;
    mat.metallic = 0.15;
    new SheetProjection(mat);
    return;
  }
  const finish = relief(kind);
  if (finish) {
    mat.albedoTexture = texture(finish.albedo);
    mat.bumpTexture = texture(finish.normal);
    mat.bumpTexture.gammaSpace = false;
    mat.metallicTexture = texture(finish.orm);
    mat.metallicTexture.gammaSpace = false;
    mat.useRoughnessFromMetallicTextureAlpha = false;
    mat.useRoughnessFromMetallicTextureGreen = true;
    mat.useMetallnessFromMetallicTextureBlue = true;
    mat.useAmbientOcclusionFromMetallicTextureRed = true;
    mat.metallic = mat.roughness = 1;
    return;
  }
  if (kind === 'balcony-rail' || kind === 'shelter-pane') {
    mat.roughness = 0.105;
    mat.metallic = 0.18;
    mat.alpha = kind === 'balcony-rail' ? 0.39 : 0.28;
    mat.needDepthPrePass = true;
  } else if (kind === 'gate-bars') {
    mat.albedoTexture.hasAlpha = true;
    mat.transparencyMode = 1;
    mat.alphaCutOff = 0.5;
    mat.metallic = 0.52;
    mat.roughness = 0.48;
  } else if (kind === 'garage') {
    mat.roughness = 0.54;
    mat.metallic = 0.38;
  } else if (kind === 'hedge' || kind === 'boundary') {
    mat.roughness = 0.92;
  } else if (kind === 'plinth' || kind === 'wall') {
    mat.metallicTexture = texture('./textures/concrete_pavement_rough_1k.jpg');
    mat.metallicTexture.gammaSpace = false;
    mat.useRoughnessFromMetallicTextureAlpha = false;
    mat.useRoughnessFromMetallicTextureGreen = true;
    mat.metallic = 0;
    mat.roughness = 1;
  } else if (kind === 'roof') {
    mat.albedoTexture = texture('./textures/gravel_concrete_diff_1k.jpg');
    mat.albedoColor.set(1.26, 1.18, 1.12);
  } else if (kind === 'brick') {
    mat.albedoColor.set(3.4, 4.1, 4.4);
    mat.roughness = 0.87;
    mat.bumpTexture.level = 1.04;
  } else if (kind === 'plaster') {
    // Neutralise the warm clay wall scan while retaining its surface grain.
    mat.albedoColor.set(4.76, 7.52, 17.5);
    mat.bumpTexture.level = 0.74;
  } else if (kind === 'columns') {
    mat.albedoColor.set(1.48, 1.44, 1.39);
    mat.roughness = 0.86;
  } else if (kind === 'tower') {
    const mask = texture(towerLights());
    mat.emissiveTexture = mask;
    mask.uScale = 0.5;
    mask.vScale = 1 / 16;
    mask.wrapU = mat.albedoTexture.wrapU;
    mask.wrapV = mat.albedoTexture.wrapV;
    mat.roughness = 0.43;
    mat.metallic = 0.09;
    mat.albedoColor.set(1.08, 1.07, 1.06);
  } else if (
    kind === 'window' ||
    kind === 'residential-pane' ||
    kind === 'warm-room' ||
    kind === 'cool-room'
  ) {
    // Broad rather than point-like glints on the terrace doors.
    mat.roughness = 0.205;
    mat.metallic = 0.17;
    mat.specularIntensity = 0.79;
    mat.environmentIntensity = 1.16;
    if (kind === 'window') mat.albedoColor.set(1.58, 1.77, 1.98);
    if (kind === 'residential-pane') mat.albedoColor.set(1.31, 1.42, 1.57);
  } else if (kind === 'shop-glass') {
    // Preserve shelf contrast at normal incidence. StreetLight adds the
    // reflected street to the outer pane, independently of the cards.
    mat.alpha = 0.49;
    mat.roughness = 0.105;
    mat.metallic = 0.26;
    mat.albedoColor.set(0.74, 0.93, 1.12);
  } else if (kind === 'shop-recess') {
    // A diffuse back plane receives muted light from inside; the surveyed
    // glass, ironwork and cards sit in front as separate physical layers.
    mat.roughness = 0.8;
    mat.metallic = 0;
    mat.emissiveTexture = mat.albedoTexture;
    mat.emissiveColor.set(0.29, 0.3, 0.28);
    mat.directIntensity = 0.46;
  }
}

// On a folded surface each facet otherwise has a different projected texel
// density. Project the finish onto the crown along the view ray so all facets
// agree on the rib phase and its screen derivative, without moving any vertices.
class SheetProjection extends CityMaterial {
  constructor(material) {
    super(material, 'Sheet projection', 187, {}, true, true);
  }
  getClassName() {
    return 'SheetProjection';
  }
  getAttributes(attributes) {
    if (!attributes.includes('uv')) attributes.push('uv');
  }
  chunks(stage) {
    if (stage === 'vertex')
      return {
        CUSTOM_VERTEX_DEFINITIONS: `
        #ifndef UV1
        attribute uv: vec2f;
        #endif
        varying sheetData: vec2f;`,
        CUSTOM_VERTEX_UPDATE_WORLDPOS: 'vertexOutputs.sheetData = vertexInputs.uv;',
      };
    if (stage !== 'fragment') return null;
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: 'varying sheetData: vec2f;',
      CUSTOM_FRAGMENT_BEFORE_LIGHTS: `
      let sheetAxis: vec3f = vec3f(-normalW.z,0.,normalW.x);
      let sheetFacing: f32 = dot(viewDirectionW,normalW);
      let sheetSlope: f32 = dot(viewDirectionW,sheetAxis)/max(sheetFacing,0.02);
      let sheetPhase: f32 = fragmentInputs.sheetData.x+fragmentInputs.sheetData.y*sheetSlope;
      let sheetWidth: f32 = fwidth(sheetPhase);
      // Width is in periods per pixel. Remove harmonics first, then the
      // fundamental at Nyquist. Keep the same mean as the near profile
      // (26% crown and two half-weight 12.5% transitions).
      let sheetWeight: f32 = (1.-smoothstep(0.22,0.5,sheetWidth))*smoothstep(0.02,0.1,sheetFacing);
      let sheetWave: f32 = cos(6.2831853*sheetPhase);
      let sheetClose: f32 = 1.-smoothstep(0.13,0.255,abs(fract(sheetPhase+0.5)-0.5));
      let sheetNear: f32 = 1.-smoothstep(0.055,0.20,sheetWidth);
      let sheetRib: f32 = 0.385 + sheetWeight*mix(0.49*sheetWave,sheetClose-0.385,sheetNear);
      surfaceAlbedo *= 0.22+0.76*sheetRib;
      normalW=normalize(normalW+sheetAxis*(0.17*sheetNear*sheetWeight*sin(6.2831853*sheetPhase)));
      `,
    };
  }
}
