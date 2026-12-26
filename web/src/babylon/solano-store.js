import { LoadAssetContainerAsync, VertexBuffer } from '@babylonjs/core';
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

function fitFoot(mesh, anchor, ground, floor) {
  const positions = mesh.getVerticesData(VertexBuffer.PositionKind, true, true);
  for (let i = 0; i < positions.length; i += 3) {
    const height = positions[i + 1];
    if (height >= 0.38) continue;
    const weight = Math.min(1, (0.38 - height) / 0.32);
    positions[i + 1] += weight * (footElevation(anchor, ground, positions[i]) - floor);
  }
  mesh.setVerticesData(VertexBuffer.PositionKind, positions);
}

export async function installStore(scene, shadow, pilot) {
  const { tenant, anchor } = pilot.storefront;
  const floor = footElevation(anchor, pilot.ground, 0);
  const yaw = Math.atan2(-anchor.dy, -anchor.dx);
  // A single tenant occupies the opening. Keep its three small tiers ready
  // to switch without loading new materials or compiling during a turn.
  const tiers = [];
  let shell, glass;
  for (let lod = 0; lod < 3; lod++) {
    const kit = await LoadAssetContainerAsync('./models/buceo/solano/' + tenant + '-' + lod + '.glb', scene, {
      pluginExtension: '.glb',
    });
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
    shadow.addShadowCaster(opaque, false);
    tiers.push({ root, triangles: (opaque.getTotalIndices() + pane.getTotalIndices()) / 3 });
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
  let tier = 2;
  tiers[tier].root.setEnabled(true);
  return {
    glass,
    shell,
    floor,
    displayX,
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
    stats: () => ({ tenant, tier, triangles: tiers[tier].triangles, floor }),
  };
}
