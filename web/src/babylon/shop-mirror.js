import { MirrorTexture, Plane, MaterialPluginBase, ShaderLanguage, Vector3 } from '@babylonjs/core';
import { clipRoadMirror } from './rain.js';

// Only the outer glazing layer from shopLayers can receive the planar pass.
// Backing cards, side streets and other planes keep their local probe.
export function panes(openings) {
  return openings
    .filter(({ position: [x, , z] }) => Math.hypot(x + 110, z + 187) <= 35)
    .map(({ position: [x, y, z], angle, width }) => {
      const nx = Math.sin(angle),
        nz = Math.cos(angle);
      const center = new Vector3(x + 116 + nx * 0.062, y - 15, z + 188 + nz * 0.062);
      return { center, width, plane: Plane.FromPositionAndNormal(center, new Vector3(-nx, 0, -nz)) };
    });
}
export function dominant(panels, eye, forward, current) {
  let best = null,
    score = 0;
  for (const panel of panels) {
    const { center, width, plane } = panel;
    const facing = -plane.signedDistanceTo(eye);
    if (facing < 0.15) continue;
    const delta = center.subtract(eye);
    const d = delta.length();
    if (d > 28) continue;
    const view = Vector3.Dot(delta, forward) / d;
    if (view < 0.7) continue;
    const area = ((Math.min(5, width) * facing * view ** 5) / (d * d * d)) * (current === panel ? 1.25 : 1);
    if (area > score) {
      best = panel;
      score = area;
    }
  }
  return best;
}

export function shopMirror(scene, pilot, mat, enabled) {
  if (!mat || !pilot.shopOpenings) return;
  const panels = panes(pilot.shopOpenings);
  const target = new MirrorTexture('Storefront', { width: 512, height: 288 }, scene, false);
  const stats = clipRoadMirror(scene, target);
  const shader = new ShopReflection(mat, target);
  let active = null,
    previous = null;
  scene.onBeforeRenderObservable.add(() => {
    const eye = scene.activeCamera;
    const next =
      enabled() && Math.hypot(eye.position.x - 6, eye.position.z - 1) < 64
        ? dominant(panels, eye.position, eye.getForwardRay().direction, active)
        : null;
    if (!next && active) {
      const index = scene.customRenderTargets.indexOf(target);
      if (index >= 0) scene.customRenderTargets.splice(index, 1);
    }
    if (next && !active) scene.customRenderTargets.push(target);
    active = next;
    shader.panel = active;
    if (!active) return;
    target.mirrorPlane = active.plane;
    // Never sample the render target while writing to it. The road pass
    // already supplies the streamed buildings, crowd and both fleet LODs.
    if (previous !== pilot.mirror.renderList) {
      previous = pilot.mirror.renderList;
      target.renderList = previous.filter((m) => m.material !== mat && m.name !== 'shop-glass');
    }
  });
  return () => (active ? { ...stats } : null);
}

class ShopReflection extends MaterialPluginBase {
  constructor(mat, target) {
    super(mat, 'Storefront planar capture', 191, {}, true, true);
    this.target = target;
  }
  getClassName() {
    return 'BuceoShopReflection';
  }
  isCompatible(language) {
    return language === ShaderLanguage.WGSL;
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
      plane ? 1 : 0
    );
  }
  getCustomCode(stage) {
    if (stage !== 'fragment') return null;
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `
 var shopCaptureSampler: sampler;
 var shopCapture: texture_2d<f32>;`,
      CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: `
 #ifdef REFLECTION
 {
 let eq=uniforms.panePlane;
 let worldPane=fragmentInputs.vPositionW;
 let separation=abs(dot(eq.xy,worldPane.xz)+eq.z);
 if(eq.w>.5 && separation<.055 && abs(dot(normalW.xz,eq.xy))>.99){
  let clip=scene.viewProjection*vec4f(worldPane,1.);
  let screen=vec2f(.5)+vec2f(.5,-.5)*clip.xy/clip.w;
  let reflected=textureSampleLevel(shopCapture,shopCaptureSampler,screen,0.).rgb;
  let edge=1.-abs(dot(normalW,viewDirectionW));
  let fade=1.-smoothstep(18.,28.,length(scene.vEyePosition.xyz-worldPane));
  finalRadianceScaled=mix(finalRadianceScaled,reflected*(.54+.46*edge),.9*fade);
 }
 }
 #endif
 `,
    };
  }
}
