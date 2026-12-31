import { shopPoint } from './solano-store.js';
import { CityMaterial } from './city-material.js';
import { MirrorTexture, Plane, Vector3 } from '@babylonjs/core';
import { clipRoadMirror } from './rain.js';

// Only the outer glazing layer from shopLayers can receive the planar pass.
// Backing cards, side streets and other planes keep their local probe.
export function panes(openings) {
  return openings.map(({ position: [x, y, z], angle, width, height = 3 }) => {
    const nx = Math.sin(angle),
      nz = Math.cos(angle);
    const center = new Vector3(x + 116 + nx * 0.062, y - 15, z + 188 + nz * 0.062);
    return { center, width, height, plane: Plane.FromPositionAndNormal(center, new Vector3(-nx, 0, -nz)) };
  });
}
export function dominant(panels, eye, forward, current, closeOnly = false) {
  let best = null,
    score = 0;
  for (const panel of panels) {
    const { center, width, plane } = panel;
    // Keep the local probe for small or oblique windows. Hysteresis
    // prevents repeatedly adding/removing a full scene pass on the boundary.
    const limit = closeOnly ? (panel === current ? 13 : 10) : 28;
    if (Vector3.DistanceSquared(eye, center) > limit * limit) continue;
    const facing = -plane.signedDistanceTo(eye);
    if (facing < 0.15) continue;
    const delta = center.subtract(eye);
    const d = delta.length();

    const view = Vector3.Dot(delta, forward) / d;
    if (view < 0.7) continue;
    if (closeOnly && (view < (panel === current ? 0.83 : 0.9) || facing < 0.28 * d)) continue;
    const area = ((Math.min(5, width) * facing * view ** 5) / (d * d * d)) * (current === panel ? 1.25 : 1);
    if (area > score) {
      best = panel;
      score = area;
    }
  }
  return best;
}

// Bound the reflected view by the union of the coplanar shop windows.
// A full reflected camera frustum can submit an entire block even when
// the visible portion of the storefront is only a few metres across.
export function aperture(panels, active, eye) {
  const { plane, center } = active;
  const n = plane.normal;
  const side = new Vector3(n.z, 0, -n.x);
  const reflected = eye.subtract(n.scale(2 * plane.signedDistanceTo(eye)));
  let left = Infinity,
    right = -Infinity,
    top = -Infinity,
    bottom = Infinity;
  for (const pane of panels) {
    if (
      Math.abs(plane.signedDistanceTo(pane.center)) > 0.06 ||
      Math.abs(Vector3.Dot(n, pane.plane.normal)) < 0.99
    )
      continue;
    const u = Vector3.Dot(pane.center.subtract(center), side);
    left = Math.min(left, u - pane.width / 2);
    right = Math.max(right, u + pane.width / 2);
    top = Math.max(top, pane.center.y + pane.height / 2);
    bottom = Math.min(bottom, pane.center.y - pane.height / 2);
  }
  const point = (u, v) => new Vector3(center.x + side.x * u, v, center.z + side.z * u);
  const corners = [point(left, bottom), point(right, bottom), point(right, top), point(left, top)];
  return corners.map((v, i) => {
    const cut = Plane.FromPoints(reflected, v, corners[(i + 1) % 4]);
    if (cut.signedDistanceTo(center) < 0) {
      cut.normal.scaleInPlace(-1);
      cut.d *= -1;
    }
    // Allow for slightly stepped frames and the width of a filtered texel.
    cut.d += 0.18;
    return cut;
  });
}
export function throughGlass(box, cuts) {
  return cuts.every((cut) => box.vectorsWorld.some((p) => cut.signedDistanceTo(p) >= 0));
}

export function storePanel(anchor, floor) {
  const [x, y] = shopPoint(anchor, 0, -0.175);
  const center = new Vector3(x + 116, floor + 1.45 - 15, 188 - y);
  return {
    center,
    width: 4.98,
    height: 2.65,
    plane: Plane.FromPositionAndNormal(center, new Vector3(anchor.dy, 0, anchor.dx)),
  };
}

// Streamed sectors share a material. Use one small representative per
// layout, including separate ordinary and instanced draws.
export function mirrorSamples(list) {
  const samples = new Map();
  for (const mesh of list) {
    if (!mesh.isEnabled() || !mesh.isVisible || !mesh.material) continue;
    // Wheel copies share their source material but need an instanced draw.
    if (mesh.sourceMesh) {
      samples.set(mesh.sourceMesh, mesh);
      continue;
    }
    if (!mesh.geometry) continue;
    const key = mesh.material.uniqueId + '/' + mesh.geometry.getVerticesDataKinds().join(',');
    const previous = samples.get(key);
    if (!previous || mesh.getTotalIndices() < previous.getTotalIndices()) samples.set(key, mesh);
  }
  return [...samples.values()];
}

export function shopMirror(scene, pilot, mat, enabled) {
  if (!mat || !pilot.shopOpenings) return;
  const panels = panes(pilot.shopOpenings);
  const store = pilot.store;
  let display;
  if (store) {
    // Both panes use the same pass. Include the recessed door in the
    // culling aperture, but rank the entire frontage as one candidate.
    display = storePanel(pilot.storefront.anchor, store.floor);
    panels.push(display);
  }
  const size = pilot.riveraTrial ? { width: 960, height: 540 } : { width: 512, height: 288 };
  const target = new MirrorTexture('Storefront', size, scene, false);
  if (pilot.riveraTrial) mat.alpha = 0.58;
  let cuts = [];
  const visible = [];
  const stats = clipRoadMirror(
    scene,
    target,
    (mesh) => throughGlass(mesh.getBoundingInfo().boundingBox, cuts),
    visible
  );
  const shader = new ShopReflection(mat, target);
  shader.filter = pilot.streetStudy;
  shader.gain = pilot.riveraTrial ? 1.85 : 1;
  const glazing = store && new ShopReflection(store.glass, target);
  if (glazing) {
    glazing.filter = shader.filter;
    glazing.gain = 1.48;
    glazing.recess = true;
  }
  const reflectable = (m) => m.material !== mat && m.material !== store?.glass && m.name !== 'shop-glass';
  let active = null,
    priming = false,
    previous = null;
  scene.onBeforeRenderObservable.add(() => {
    if (priming) return;
    const eye = scene.activeCamera;
    const next = enabled()
      ? dominant(panels, eye.position, eye.getForwardRay().direction, active, pilot.stablePlay)
      : null;
    if (!next && active) {
      const index = scene.customRenderTargets.indexOf(target);
      if (index >= 0) scene.customRenderTargets.splice(index, 1);
      // No further capture will refresh these references until a pane returns.
      previous = null;
      target.renderList = [];
      visible.length = 0;
    }
    if (next && !active) scene.customRenderTargets.push(target);
    active = next;
    shader.panel = active;
    if (glazing) glazing.panel = active === display ? display : null;
    if (!active) return;
    target.mirrorPlane = active.plane;
    cuts = aperture(panels, active, eye.position);
    // Never sample the render target while writing to it. The road pass
    // already supplies the streamed buildings, crowd and both fleet LODs.
    if (previous !== pilot.mirror.renderList) {
      previous = pilot.mirror.renderList;
      target.renderList = previous.filter(reflectable);
    }
  });
  const read = () =>
    active || priming ? { ...stats, ...(display && active === display ? { storefront: true } : {}) } : null;
  // A mirror uses a different target format, winding and clip plane. The
  // main pass cannot populate these pipelines. Prime only at initial load.
  read.prime = (draw, samples) => {
    if (!panels.length || !enabled() || active) return draw();
    const previousPlane = target.mirrorPlane;
    const previousFilter = target.getCustomRenderList;
    const previousList = target.renderList;
    priming = true;
    try {
      target.mirrorPlane = panels[0].plane;
      target.renderList = pilot.mirror.renderList.filter(reflectable);
      for (const sample of samples ?? [])
        if (['garage', 'columns', 'panel-concrete'].includes(sample.name)) target.renderList.push(sample);
      target.getCustomRenderList = (_pass, list) => mirrorSamples(list);
      scene.customRenderTargets.push(target);
      draw();
    } finally {
      priming = false;
      const index = scene.customRenderTargets.indexOf(target);
      if (index >= 0) scene.customRenderTargets.splice(index, 1);
      target.getCustomRenderList = previousFilter;
      target.renderList = previousList;
      target.mirrorPlane = previousPlane;
    }
  };
  read.plane = () => active?.plane;
  return read;
}

class ShopReflection extends CityMaterial {
  constructor(mat, target) {
    super(mat, 'Storefront planar capture', 191, {}, true, true);
    this.target = target;
  }
  getClassName() {
    return 'BuceoShopReflection';
  }
  getSamplers(list) {
    list.push('shopCapture');
  }
  getUniforms() {
    return { ubo: [{ name: 'panePlane', size: 4, type: 'vec4' }] };
  }
  bindForSubMesh(buffer) {
    const plane = this.panel?.plane;
    buffer.setTexture('shopCapture', this.target);
    buffer.updateFloat4(
      'panePlane',
      plane?.normal.x ?? 0,
      plane?.normal.z ?? 0,
      plane?.d ?? 0,
      plane ? this.gain : 0
    );
  }
  chunks(stage) {
    if (stage !== 'fragment') return null;
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `
 var shopCaptureSampler: sampler;
 var shopCapture: texture_2d<f32>;`,
      CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: `
 #ifdef REFLECTION
 {
 let eq: vec4f =uniforms.panePlane;
 let worldPane: vec3f =fragmentInputs.vPositionW;
 let offsetPane: f32 = dot(eq.xy,worldPane.xz)+eq.z;
 let separation: f32 = abs(offsetPane);
 if(eq.w>.5 && ${this.recess ? '(separation<.055 || abs(offsetPane-.355)<.025)' : 'separation<.055'} && abs(dot(normalW.xz,eq.xy))>.99){
  // Move the virtual sample by twice the distance between the door
  // and display planes, preserving the direction of the reflected ray.
  let samplePane: vec3f = ${this.recess ? 'worldPane-2.*offsetPane*vec3f(eq.x,0.,eq.y)' : 'worldPane'};
  let clip: vec4f =scene.viewProjection*vec4f(samplePane,1.);
  let screen: vec2f =vec2f(.5)+vec2f(.5,-.5)*clip.xy/clip.w;
  var reflected: vec3f =textureSampleLevel(shopCapture,shopCaptureSampler,screen,0.).rgb;
  ${
    this.filter
      ? `
  // A one-texel tent suppresses stair steps on the half-size mirror.
  let apertureX: vec2f =vec2f(1./960.,0.);
  let apertureY: vec2f =vec2f(0.,1./540.);
  let neighbors: vec3f =textureSampleLevel(shopCapture,shopCaptureSampler,screen+apertureX,0.).rgb
    +textureSampleLevel(shopCapture,shopCaptureSampler,screen-apertureX,0.).rgb
    +textureSampleLevel(shopCapture,shopCaptureSampler,screen+apertureY,0.).rgb
    +textureSampleLevel(shopCapture,shopCaptureSampler,screen-apertureY,0.).rgb;
  reflected=.5*reflected+.125*neighbors;
  `
      : ''
  }
  let edge: f32 =1.-abs(dot(normalW,viewDirectionW));
  let fade: f32 =1.-smoothstep(18.,28.,length(scene.vEyePosition.xyz-worldPane));
  ${
    this.recess
      ? `let border: f32 =min(min(screen.x,screen.y),min(1.-screen.x,1.-screen.y));
  finalRadianceScaled=mix(finalRadianceScaled,reflected*eq.w*(.30+.95*edge*edge),.94*fade*smoothstep(0.,.035,border));`
      : 'finalRadianceScaled=mix(finalRadianceScaled,reflected*eq.w*(.32+.74*edge*edge),.91*fade);'
  }
 }
 }
 #endif
 `,
    };
  }
}
