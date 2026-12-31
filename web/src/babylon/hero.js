import { crumple } from './crumple.js';
import { conceptApron, gtBumper, inletVanes } from './coach-detail.js';
import { tyreShade } from './tyre-shade.js';
import { brakes } from './brakes.js';
import { coachFinish } from './coach-finish.js';
import { elyseeParts } from './elysee.js';
import { indicators } from './indicators.js';
import { Mesh, VertexData, PBRMaterial, Color3, TransformNode, Vector3 } from '@babylonjs/core';
import { assetStreams, assetBytes } from './asset-streams.js';
import { selectedVehicle } from './vehicles.js';
import { FleetSurface, passengerGlass } from './fleet-surfaces.js';

// Use the same loader as the rest of the fleet, then move only the model's
// buffers into Babylon. No extra scene, render loop or animation skeleton.
const finishes = {
  paint: [0x9f2422, 0.43, 0.29, 0.095],
  roof: [0xb3c8de, 0.51, 0.115, 0.066],
  glass: [0x506975, 0.31, 0.13, 0.072],
  chrome: [0xffffff, 0.79, 0.215],
  alloy: [0xffffff, 0.77, 0.2],
  trim: [0xffffff, 0.24, 0.46],
  body: [0xffffff, 0.24, 0.415],
  tyre: [0xf2f3f4, 0.02, 0.73],
  front: [0xffffff, 0.24, 0.16, 0.08],
  rear: [0xffffff, 0.24, 0.16, 0.078],
};

function finish(scene, key, concept) {
  const [color, metallic, roughness, coat] = finishes[key];
  const mat = new PBRMaterial('GT ' + key, scene);
  mat.albedoColor = Color3.FromInts(color >> 16, (color >> 8) & 255, color & 255).toLinearSpace();
  mat.metallic = metallic;
  mat.roughness = roughness;
  // Trim and spokes are open surfaces with hard edges.
  mat.backFaceCulling = key === 'glass';
  if (coat) {
    mat.clearCoat.isEnabled = true;
    mat.clearCoat.intensity = 0.98;
    mat.clearCoat.roughness = coat;
  }
  if (key === 'glass') {
    glazing(mat);
  }
  if (key === 'alloy') mat.environmentIntensity = 1.42;
  // The detailed Play GLB has a much lower, more steeply raked windscreen.
  coachFinish(
    mat,
    { body: 'cabin', tyre: 'wheel', front: 'lens', rear: 'lens' }[key] ?? key,
    concept ? [0.681, 0.932] : undefined
  );
  return mat;
}

function glazing(mat) {
  // Keep a readable cabin at normal incidence and let the clear coat
  // reflect the sky at glancing angles on the windscreen and door glass.
  mat.clearCoat.isEnabled = true;
  mat.clearCoat.intensity = 0.85;
  mat.clearCoat.roughness = 0.072;
  mat.clearCoat.indexOfRefraction = 1.52;
  mat.alpha = 0.71;
  mat.needDepthPrePass = true;
  mat.backFaceCulling = true;
}

function mount(pilot, root, triangles, front, rear, doors) {
  // Only the sprung body pivots at hub height. Wheel transforms and the
  // underbody contact remain in the unsprung, road-aligned local frame.
  const shell = new TransformNode('Suspension', root.getScene());
  shell.setPivotPoint(new Vector3(0, pilot.start.radius, 0));
  for (const part of root.getChildMeshes(true)) {
    if (part.name !== 'contact') part.parent = shell;
  }
  shell.parent = root;
  const calipers =
    pilot.integral && (pilot.vehicle === 'gt' || pilot.vehicle === 'taxi')
      ? brakes(root, pilot.vehicle === 'taxi')
      : null;
  const patches = calipers ? tyreShade(root, pilot.start.axles) : null;
  const blink = indicators(shell, front, rear, pilot.vehicle === 'taxi');
  // Include both the indicator strips and articulated door panels in the rest pose.
  if (doors) for (const door of doors) door.parent = shell;
  const crash = crumple(shell, pilot.vehicle === 'taxi', pilot.vehicle === 'gt' || pilot.vehicle === 'taxi');
  function suspend(player) {
    crash(player.damage);
    patches?.(player);
    shell.position.y = player.bodyLift ?? 0;
    shell.rotation.set(player.bodyRoll ?? 0, 0, player.bodyPitch ?? 0);
    lighting(player);
  }
  let mode = 'auto',
    automatic = false,
    stopping = false;
  function update() {
    const dark = mode === 'auto' ? automatic : mode !== 'apagada';
    front.emissiveColor.set(
      ...(mode === 'alta' ? [2.2, 2.45, 2.8] : dark ? [1.34, 1.55, 1.8] : [0.23, 0.255, 0.29])
    );
    rear.emissiveColor.set(
      ...(stopping ? [1.24, 0.018, 0.007] : dark ? [0.91, 0.013, 0.003] : [0.17, 0.003, 0.002])
    );
  }
  function night(on) {
    automatic = on;
    update();
  }
  function lighting(player) {
    blink(player.flashing, player.filament);
    if (stopping === !!player.braking && mode === (player.lights ?? 'auto')) return;
    stopping = !!player.braking;
    mode = player.lights ?? 'auto';
    update();
  }
  update();
  pilot.hero = { night, lighting, suspend, triangles, shell, calipers };
  return pilot.hero;
}

const paint = { sedan: 0x547699, hatch: 0x9e3836, suv: 0x415861, van: 0xd4d5ce };

export function finishPlayer(scene, pilot, shadow, vehicle) {
  // The district adapter already batched the original player GLB, including
  // wheel instances, plate UVs and panel cuts. Keep its exact local frame.
  const root = scene.getTransformNodeByName('Player');
  const parts = root.getChildMeshes();
  const material = (kind) => parts.find((m) => m.name === 'car-' + kind).material;
  const body = material('paint');
  const rgb = paint[vehicle];
  body.albedoColor = Color3.FromInts(rgb >> 16, (rgb >> 8) & 255, rgb & 255).toLinearSpace();
  body.metallic = vehicle === 'van' ? 0.26 : 0.52;
  body.roughness = 0.285;
  body.clearCoat.isEnabled = true;
  body.clearCoat.intensity = 0.95;
  body.clearCoat.roughness = 0.105;
  new FleetSurface(body);
  const glass = material('glass');
  glass.albedoColor.set(0.021, 0.043, 0.061);
  glass.alpha = 0.69;
  passengerGlass(glass);
  shadow.removeShadowCaster(parts.find((m) => m.name === 'car-glass'));
  const triangles = parts.reduce((sum, mesh) => sum + mesh.getTotalIndices() / 3, 0);
  return mount(pilot, root, triangles, material('front'), material('rear'));
}

// Download only the selected body. The common car already supplies
// the other variants, so they need no second GLB.
export function heroBody(pilot, read = assetBytes) {
  const vehicle = selectedVehicle(pilot.vehicle);
  if (vehicle === 'taxi') return read('./models/elysee-taxi.glb');
  if (vehicle !== 'gt') return null;
  return pilot.riveraTrial ? read('./models/buceo/concept.glb.gz', true) : read('./models/hero-sedan.glb');
}

export async function installHero(scene, pilot, shadow) {
  const vehicle = selectedVehicle(pilot.vehicle);
  const bytes = pilot.heroBody ?? (await heroBody(pilot));
  delete pilot.heroBody;
  if (vehicle === 'taxi') {
    const root = scene.getTransformNodeByName('Player');
    const { triangles, front, rear, doors, steering } = elyseeParts(
      scene,
      root,
      shadow,
      bytes,
      !!pilot.urban
    );
    const hero = mount(pilot, root, triangles, front, rear, doors);
    if (doors) {
      hero.doors = doors;
      hero.steering = steering;
    }
    return hero;
  }
  if (vehicle !== 'gt') return finishPlayer(scene, pilot, shadow, vehicle);
  const { parts } = assetStreams(bytes);
  return assembleHero(parts, scene, pilot, shadow);
}

// In hero-sedan.glb two disconnected rubber strips are baked into 'body'.
// Remove only whole faces in the measured strip bounds. The glass shader
// draws both the parked and sweeping blades, including on the return stroke.
function withoutStaticBlades(positions, indices) {
  const blade = (i) => {
    const x = positions[3 * i],
      y = positions[3 * i + 1],
      z = positions[3 * i + 2];
    return x >= 1.086 && x < 1.23 && y > 0.965 && y < 1.037 && Math.abs(z) < 0.709;
  };
  const kept = [];
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i],
      b = indices[i + 1],
      c = indices[i + 2];
    if (!blade(a) || !blade(b) || !blade(c)) kept.push(a, b, c);
  }
  return kept;
}

export function assembleHero(model, scene, pilot, shadow) {
  const parent = scene.getTransformNodeByName('Player');
  const axles = parent.getChildren((n) => n.name === 'Axle');
  if (axles.length !== 4) throw Error('GT sedan requires four independent wheel transforms');
  // The plate UVs, underbody occlusion, seats and cut panel joints are shared
  // with v3. Remove obsolete casters before collecting the planar render list.
  const keep = new Set(
    pilot.riveraTrial ? ['contact', 'car-plate'] : ['contact', 'cabin', 'seals', 'car-plate']
  );
  for (const mesh of parent.getChildMeshes()) {
    // Maintain clearance between the rear-view mirror and the lower windscreen.
    if (mesh.name === 'cabin') {
      mesh.scaling.y = 0.96;
      if (mesh.material && !mesh.material.pluginManager?.getPlugin('Coach finish'))
        coachFinish(mesh.material, 'cabin');
    }
    if (keep.has(mesh.name) || mesh.isAnInstance) continue;
    shadow.removeShadowCaster(mesh);
    mesh.dispose();
  }
  let triangles = 0;
  const lights = {};
  model.forEach(({ name, geometry }) => {
    if (!geometry) return;
    const { position, normal, color } = geometry.attributes;
    const mesh = new Mesh('GT ' + name, scene);
    const data = new VertexData();
    data.positions = position.array;
    data.normals = normal.array;
    data.indices =
      name === 'body' && !pilot.riveraTrial
        ? withoutStaticBlades(position.array, geometry.index.array)
        : geometry.index.array;
    const rgba = (data.colors = new Float32Array(position.count * 4));
    for (let i = 0; i < position.count; i++) {
      rgba[4 * i] = color.getX(i);
      rgba[4 * i + 1] = color.getY(i);
      rgba[4 * i + 2] = color.getZ(i);
      rgba[4 * i + 3] = 1;
    }
    if (name === 'trim' && !pilot.riveraTrial) inletVanes(data);
    if (name === 'paint' && !pilot.riveraTrial) gtBumper(data);
    if (name === 'roof' && pilot.riveraTrial && pilot.riveraDetail) conceptApron(data);
    mesh.material = finish(scene, name, pilot.riveraTrial);
    if (pilot.riveraTrial && name === 'paint') {
      mesh.material.albedoColor = Color3.FromHexString('#8395a3').toLinearSpace();
      mesh.material.roughness = 0.22;
      mesh.material.metallic = 0.64;
    }
    if (pilot.riveraDetail && name === 'paint') {
      // A pigmented base under a smoother dielectric coat. The sill picks
      // up road dust in local model space and follows the suspension.
      mesh.material.albedoColor = Color3.FromHexString('#973934').toLinearSpace();
      mesh.material.roughness = 0.31;
      mesh.material.metallic = 0.46;
      mesh.material.clearCoat.isEnabled = true;
      mesh.material.clearCoat.intensity = 0.91;
      mesh.material.clearCoat.roughness = 0.106;
      for (let i = 0; i < position.count; i++) {
        const dust = Math.max(0, Math.min(1, (0.51 - position.array[3 * i + 1]) * 2.3));
        rgba[4 * i] *= 1 - 0.24 * dust;
        rgba[4 * i + 1] *= 1 + 0.44 * dust;
        rgba[4 * i + 2] *= 1 + 0.27 * dust;
      }
    }
    // Limit direct glints from the body without changing its finish.
    if (pilot.stablePlay && pilot.riveraDetail && (name === 'roof' || name === 'paint')) {
      mesh.material.specularIntensity = 0.58;
    }
    data.applyToMesh(mesh);
    // The detailed GT uses a different GLB with both face orientations.
    if (pilot.riveraTrial && name === 'glass') {
      mesh.material.alpha = pilot.riveraDetail ? 0.76 : 0.87;
      mesh.material.backFaceCulling = false;
      mesh.material.twoSidedLighting = true;
    }
    mesh.receiveShadows = true;
    if (name === 'tyre' || name === 'alloy') {
      axles.forEach((axle, i) => {
        const part = i ? mesh.createInstance(mesh.name + i) : mesh;
        part.parent = axle;
        // The axle mirrors the local +Z face. Both rims start facing -Z.
        if (pilot.riveraTrial) part.rotation.y = Math.PI;
      });
      triangles += (4 * data.indices.length) / 3;
    } else {
      mesh.parent = parent;
      triangles += data.indices.length / 3;
    }
    if (name === 'front' || name === 'rear') lights[name] = mesh.material;
    if (name !== 'glass') shadow.addShadowCaster(mesh);
  });
  return mount(pilot, parent, triangles, lights.front, lights.rear);
}
