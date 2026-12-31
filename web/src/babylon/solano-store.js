import { installKits, releaseUnusedMaps } from './kit-textures.js';
import { CityMaterial } from './city-material.js';
import { VertexBuffer } from '@babylonjs/core';
import { bay } from '../rivera-lab/solano-bay.js';

export function shopTier(distance, current) {
  if (distance < (current === 0 ? 11 : 9)) return 0;
  if (distance < (current <= 1 ? 33 : 29)) return 1;
  return 2;
}

export function shopPoint(anchor, right, out) {
  const { x, y, dx, dy } = anchor;
  return [x - dx * right - dy * out, y - dy * right + dx * out];
}

// Fit only the plinth and sill to the sloping pavement. Keep the sign level,
// the door vertical and the steps flush at the bottom of every detail tier.
export function footElevation(anchor, ground, right) {
  const [x, y] = shopPoint(anchor, right, 0.06);
  return ground.heightAt(x, y) + 0.022;
}

export function fitFoot(mesh, anchor, ground, floor) {
  const positions = mesh.getVerticesData(VertexBuffer.PositionKind, true, true);
  for (let i = 0; i < positions.length; i += 3) {
    const height = positions[i + 1];
    if (height >= 0.38) continue;
    const weight = Math.min(1, (0.38 - height) / 0.32);
    // The rendered apron can lie below the bilinear grid. Carry the same
    // buried return as the adjacent masonry, without lowering the tread.
    const footing = height === 0 ? 0.25 : 0;
    positions[i + 1] += weight * (footElevation(anchor, ground, positions[i]) - floor) - footing;
  }
  mesh.setVerticesData(VertexBuffer.PositionKind, positions);
}

export async function installStore(scene, shadow, pilot, timeline) {
  const { tenant, anchor, room } = pilot.storefront;
  const floor = footElevation(anchor, pilot.ground, 0);
  const yaw = Math.atan2(-anchor.dy, -anchor.dx);
  // A single tenant occupies the opening. Keep its three small tiers ready
  // to switch without loading new materials or compiling during a turn.
  const tiers = [];
  let shell, glass, interior;
  const front = room ? 'open-coffee' : tenant;
  const files = [];
  for (let lod = 0; lod < 3; lod++) {
    files.push(front + '-' + lod + '.glb');
    if (room) files.push('interiors/' + room + '-' + lod + '.glb');
  }
  const kits = [];
  await installKits(scene, files, (kit) => kits.push(kit));
  timeline?.mark('storeImportEnd');
  for (let lod = 0; lod < 3; lod++) {
    const kit = kits.shift();
    const root = kit.meshes[0];
    root.position.set(anchor.x + 116, floor - 15, 188 - anchor.y);
    root.rotationQuaternion = null;
    root.rotation.y = yaw;
    const opaque = kit.meshes.find((m) => m.material?.name === 'Shell');
    const pane = kit.meshes.find((m) => m.material?.name === 'Pane');
    if (!opaque || !pane) throw Error('Incomplete Solano storefront');
    fitFoot(opaque, anchor, pilot.ground, floor);
    shell ??= opaque.material;
    glass ??= pane.material;
    root.setEnabled(false);
    kit.addAllToScene();
    for (const [mesh, mat] of [
      [opaque, shell],
      [pane, glass],
    ]) {
      const source = mesh.material;
      mesh.material = mat;
      if (source !== mat) source.dispose();
      mesh.isPickable = false;
      mesh.receiveShadows = mesh === opaque;
      mesh.name = 'Solano ' + tenant + ' ' + source.name + ' ' + lod;
    }
    if (room) releaseUnusedMaps(kit);
    shadow.addShadowCaster(opaque, false);
    let indices = opaque.getTotalIndices() + pane.getTotalIndices();
    if (room) {
      const furnishings = kits.shift();
      const space = furnishings.meshes[0];
      furnishings.addAllToScene();
      space.parent = root;
      // Compress only the room depth. Keep products behind the glazing
      // and leave clearance for the original masonry at the back of the bay.
      space.scaling.z = 0.8;
      space.position.z = -0.05;
      for (const item of furnishings.meshes) {
        if (!item.getTotalVertices()) continue;
        item.isPickable = false;
        item.receiveShadows = true;
        indices += item.getTotalIndices();
        if (!interior) interior = item.material;
        else if (interior !== item.material) {
          const duplicate = item.material;
          item.material = interior;
          duplicate.dispose();
        }
      }
      releaseUnusedMaps(furnishings);
    }

    tiers.push({ root, triangles: indices / 3 });
  }
  shell.name = 'Solano finish';
  glass.name = 'Solano glazing';
  // The isolated art viewer paints a diagonal highlight into the atlas.
  // Keep that swatch off the window in the moving street scene.
  glass.albedoTexture = null;
  glass.metallicTexture = null;
  glass.albedoColor.set(0.16, 0.24, 0.27);
  glass.alpha = 0.31;
  glass.metallic = 0.18;
  glass.roughness = 0.12;
  glass.environmentIntensity = 1.18;
  const displayX = tenant === 'coffee' ? 0.62 : -0.62;
  const [x, y] = shopPoint(anchor, displayX, -0.175);
  const lighting = new DisplayLighting(shell, anchor, floor, displayX);
  const roomLight = interior && new DisplayLighting(interior, anchor, floor, displayX, true);
  let tier = 2;
  tiers[tier].root.setEnabled(true);
  return {
    glass,
    shell: room ? shell : null,
    floor,
    illuminate(lamps) {
      lighting.lamps = lamps;
      if (roomLight) roomLight.lamps = lamps;
    },
    opening: {
      position: [x, floor + 1.63, -y],
      width: bay.right - bay.left - 1.66,
      height: 2.24,
      angle: yaw,
      tint: 0xfff4e2,
    },
    select(x, y) {
      const next = shopTier(Math.hypot(x - anchor.x, y - anchor.y), tier);
      if (next === tier) return;
      tiers[tier].root.setEnabled(false);
      tier = next;
      tiers[tier].root.setEnabled(true);
    },
    stats: () => ({ tenant, room, tier, triangles: tiers[tier].triangles, floor, lamps: lighting.lamps }),
  };
}

// Evaluate the shelf lights on the storefront material only. Each light
// fades at the confines of the case, including behind the opaque jambs.
class DisplayLighting extends CityMaterial {
  constructor(mat, anchor, floor, center, interior = false) {
    super(mat, 'Solano shelf lights', 188, { SOLANO_INTERIOR: false }, true, true);
    this.interior = interior;
    this.anchor = anchor;
    this.floor = floor;
    this.center = center;
    this.lamps = 0;
  }
  prepareDefines(defines) {
    defines.SOLANO_INTERIOR = this.interior;
  }
  getClassName() {
    return 'SolanoDisplayLighting';
  }
  getUniforms() {
    return {
      ubo: [
        { name: 'shopOrigin', size: 4, type: 'vec4' },
        { name: 'shopAxis', size: 4, type: 'vec4' },
      ],
    };
  }
  bindForSubMesh(buffer) {
    const { x, y, dx, dy } = this.anchor;
    buffer.updateFloat4('shopOrigin', x + 116, this.floor - 15, 188 - y, this.lamps);
    buffer.updateFloat4('shopAxis', -dx, dy, this.center, 0);
  }
  chunks(stage) {
    if (stage !== 'fragment') return null;
    return {
      CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: `
      {
        let p: vec3f = fragmentInputs.vPositionW-uniforms.shopOrigin.xyz;
        let axisShop: vec2f = uniforms.shopAxis.xy;
        let shopU: f32 = dot(p.xz,axisShop)-uniforms.shopAxis.z;
        let shopZ: f32 = dot(p.xz,vec2f(-axisShop.y,axisShop.x));
        ${
          this.interior
            ? `
        // Two pendants light the counter. The rear shelving receives softer
        // spill and the ceiling stays dark without an extra scene light.
        let radius: f32 = length(vec2f(abs(shopU)-.95, shopZ+.946));
        let drop: f32 = max(0.,2.06-p.y);
        let cone: f32 = exp(-radius*radius/(.07+.46*drop));
        let down: f32 = (1.-smoothstep(2.,2.14,p.y))/(1.+drop*drop);
        let bulb: f32 = (1.-smoothstep(.09,.18,radius))*(1.-smoothstep(.035,.105,abs(p.y-2.05)));
        let back: f32 = smoothstep(1.25,2.58,-shopZ);
        let warm: f32 = .115+.18*back+.57*cone*down+uniforms.shopOrigin.w*(.26+.22*back+1.45*cone*down+1.2*bulb);
        finalDiffuse += surfaceAlbedo*vec3f(1.,.76,.53)*warm;
        `
            : `
        let inCase: f32 = (1.-smoothstep(1.79,1.91,abs(shopU)))*(1.-smoothstep(-.42,-.16,shopZ))
          *smoothstep(.42,.65,p.y)*(1.-smoothstep(2.42,2.75,p.y));
        let vertical: f32 = p.y-1.84;
        let spread: f32 = max(0.,-vertical);
        let nearest: f32 = shopU-clamp(floor(shopU/1.37+.5),-1.,1.)*1.37;
        let beam: f32 = exp(-nearest*nearest/(.046+.19*spread));
        let lamp: f32 = uniforms.shopOrigin.w;
        let pool: f32 = beam*(1.-smoothstep(0.,.24,vertical))/(1.+spread*spread);
        let signLight: f32 = smoothstep(2.88,2.98,p.y)*(1.-smoothstep(3.4,3.52,p.y))*smoothstep(.02,.075,shopZ);
        finalDiffuse += surfaceAlbedo*vec3f(1.,.754,.50)*
          (inCase*(.19+.45*pool+lamp*(.48+1.35*pool))+.54*lamp*signLight);
        `
        }
      }`,
    };
  }
}
