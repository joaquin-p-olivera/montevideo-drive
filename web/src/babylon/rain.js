import { Frustum, MirrorTexture, Plane, Texture, Vector3 } from '@babylonjs/core';
import { rainField } from './rain-field.js';

function legacyMask(texture) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  canvas.getContext('2d').putImageData(new ImageData(rainField(), 512, 512), 0, 0);
  const mask = texture(canvas);
  mask.gammaSpace = false;
  mask.uScale = mask.vScale = 0.33;
  mask.wrapU = mask.wrapV = Texture.WRAP_ADDRESSMODE;
  return mask;
}

const facades = new WeakSet();
export function registerFacade(mesh) {
  facades.add(mesh);
}

// Keep a metre for numeric and projection jitter. Test the entire batch in
// this mirror's view, independently of the main camera and shadow passes.
function outsideFacade(mesh, planes) {
  const corners = mesh.getBoundingInfo().boundingBox.vectorsWorld;
  return planes.some((plane) => corners.every((p) => plane.signedDistanceTo(p) < -1));
}

// RenderTargetTexture normally dispatches the entire explicit list.
// MirrorTexture installs its own reflected view before this callback.
// Only frozen sectors and registered rigid facade bounds are reliable.
export function clipRoadMirror(scene, mirror, accepts = null, visible = []) {
  const planes = Frustum.GetPlanes(scene.getTransformMatrix());
  const stats = { candidates: 0, submitted: 0 };
  mirror.getCustomRenderList = (pass, list, length) => {
    if (scene.clipPlane !== mirror.mirrorPlane) return null;
    Frustum.GetPlanesToRef(scene.getTransformMatrix(), planes);
    visible.length = 0;
    for (let i = 0; i < length; i++) {
      const m = list[i];
      if (facades.has(m) && outsideFacade(m, planes)) continue;
      if (!m.isWorldMatrixFrozen || (m.isInFrustum(planes) && (!accepts || accepts(m)))) visible.push(m);
    }
    stats.candidates = length;
    stats.submitted = visible.length;
    return visible;
  };
  return stats;
}

export function rainfall(scene, roads, center, down, texture, pilot) {
  const integral = pilot?.integral === true;
  const studio = integral && pilot.riveraTrial;
  const mask = integral ? null : legacyMask(texture);
  // A single reduced-size planar pass supplements SSR when objects leave
  // the viewport. Fit a local plane at the sedan, not the entire city.
  const mirror = new MirrorTexture(
    'Rivera',
    integral ? { width: 1280, height: 720 } : { width: 640, height: 360 },
    scene,
    true
  );
  mirror.mirrorPlane = Plane.FromPositionAndNormal(Vector3.FromArray(center), Vector3.FromArray(down));
  const play = pilot?.stablePlay && pilot.riveraDetail;
  const streetLevel = play ? 1.56 : 1.26;
  const wetRoughness = play ? 0.61 : 0.74;
  mirror.level = pilot?.film?.glass ? streetLevel : studio ? 1.68 : integral ? 0.66 : pilot ? 0.84 : 0.92;
  const visible = [];
  if (pilot) {
    pilot.mirror = mirror;
    if (integral) pilot.mirrorStats = clipRoadMirror(scene, mirror, null, visible);
    mirror.mirrorPlane = pilot.rig.floor;
  }
  mirror.renderList = scene.meshes.filter(
    (m) => !['road', 'road_concrete', 'ground', 'contact', 'mark'].includes(m.name)
  );
  for (const { mat } of roads) {
    mat.useRoughnessFromMetallicTextureAlpha = false;
    mat.useRoughnessFromMetallicTextureGreen = true;
    mat.useMetallnessFromMetallicTextureBlue = true;
  }
  const fullReflection = mirror.level;
  return (wet, planar) => {
    const mix = (dry, damp) => (1 - wet) * dry + wet * damp;
    // Keep the existing mirror alive until the last wet frame.
    // Streaming still needs the source list for storefronts on dry roads.
    if (!wet || !planar) visible.length = 0;
    if (integral) mirror.level = fullReflection * wet;
    for (const { mat, s } of roads) {
      mat.reflectionTexture = wet && planar ? mirror : null;
      if (integral) {
        const maps = mat.metadata.pavement;
        mat.metallicTexture = wet ? maps.wet : maps.dry;
        // Keep the scanned aggregate between pools, with a smoother film
        // on the wet peak. Never brighten the dry road or the SSR-only path.
        const film = studio && planar;
        // Dry polished aggregate has a broader sky reflection than the standing water.
        const polished = pilot.riveraDetail && pilot.film?.materials;
        mat.roughness = mix(polished ? 0.89 : 1, film ? wetRoughness : 1);
        mat.metallic = 1;
        mat.albedoColor.copyFromFloats(...s.tint).scaleInPlace(mix(1.07, film ? 0.74 : 0.83));
        // Counter the brown cast of the concrete scan in broad daylight.
        if (s.kind === 'road_concrete') {
          mat.albedoColor.g *= 1.13;
          mat.albedoColor.b *= 1.38;
        }
        mat.bumpTexture.level = mix(0.65, film ? (pilot.film?.glass ? 0.143 : 0.104) : 0.18);
        continue;
      }
      mat.metallicTexture = wet ? mask : null;
      mat.roughness = wet ? 1 : 0.89;
      mat.metallic = wet ? 1 : 0.01;
      mat.albedoColor.copyFromFloats(...s.tint).scaleInPlace(wet ? 0.79 : 1);
      mat.bumpTexture.level = wet ? 0.16 : 0.62;
    }
  };
}
