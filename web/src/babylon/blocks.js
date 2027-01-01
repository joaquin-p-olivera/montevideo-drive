import { registerFacade } from './rain.js';
import { shadowBatch } from './cascade-culling.js';
import { localBox } from './instance-view.js';
import { crashEffects } from './crash-effects.js';
import { wheelMist } from './wheel-mist.js';
import { weatherCar, roadFilm } from './road-film.js';
import { tyreTrails } from './tyre-trails.js';
import { grassTint } from './grass.js';
import { wheelPose } from '../wheel-contact.js';
import { streaming } from './streaming.js';
import { grove } from './grove.js';
import {
  Mesh,
  VertexData,
  PBRMaterial,
  Color3,
  TransformNode,
  Quaternion,
  Vector3,
  Plane,
} from '@babylonjs/core';
// The shared vehicle poses use intrinsic YZX angles. Babylon's built-in
// yaw/pitch/roll helper uses a different order on banked roads.
export function vehicleRotation(out, roll, heading, pitch) {
  const x = Math.sin(roll / 2),
    y = Math.sin(heading / 2),
    z = Math.sin(pitch / 2);
  const a = Math.cos(roll / 2),
    b = Math.cos(heading / 2),
    c = Math.cos(pitch / 2);
  return out.set(x * b * c + a * y * z, a * y * c + x * b * z, a * b * z - x * y * c, a * b * c - x * y * z);
}

// The surveyed geometry uses column-major right handed transforms.
// A single copy of each crown, trunk and floor is shared across all its sites.
export function templates(scene, instances, texture, study = false, trackStatic = false) {
  const groups = [];
  for (const source of instances) {
    const tree = source.name.startsWith('tree-'),
      leaves = source.name === 'tree-crowns';
    const glass = source.name === 'More Buceo panels';
    const geo = source.geometry;
    const mesh = new Mesh(source.name, scene);
    const data = new VertexData();
    const { position, normal, uv, color } = geo.attributes;
    data.positions = position.array;
    data.normals = normal.array;
    data.indices = geo.index?.array ?? Uint32Array.from({ length: position.count }, (_, i) => i);
    if (uv) data.uvs = uv.array;
    if (color) {
      const rgba = new Float32Array(position.count * 4);
      for (let i = 0; i < position.count; i++)
        rgba.set([color.getX(i), color.getY(i), color.getZ(i), 1], 4 * i);
      data.colors = rgba;
    }
    data.applyToMesh(mesh);
    const mat = (mesh.material = new PBRMaterial(source.name, scene));
    const c = source.material.color;
    mat.albedoColor = new Color3(c.r, c.g, c.b);
    mat.metallic = source.material.metalness ?? 0;
    mat.roughness = source.material.roughness ?? 0.8;
    mat.backFaceCulling = false;
    if (source.material.map) mat.albedoTexture = texture(source.material.map.image);
    if (leaves) {
      mat.albedoTexture.hasAlpha = true;
      mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHATEST;
      mat.alphaCutOff = 0.36;
    }
    if (glass) {
      mat.alpha = study ? 0.64 : 0.52;
      if (study) {
        mat.roughness = 0.137;
        mat.metallic = 0.32;
        mat.environmentIntensity = 1.64;
      }
      mat.needDepthPrePass = true;
    }
    mesh.receiveShadows = true;
    // These rigid batches refresh their full instance bounds on every selection change.
    if (['More Buceo decks', 'More Buceo frames', 'More Buceo panels'].includes(source.name))
      registerFacade(mesh);
    const bounds = trackStatic && source.name.startsWith('More Buceo ') ? localBox(mesh) : null;
    const selected = bounds && new Uint32Array(source.count);
    let previous = -1;
    const grass = source.name === 'verge-grass';
    if (grass) mesh.alwaysSelectAsActiveMesh = true;
    const matrices = new Float32Array(source.instanceMatrix.array.length);
    if (grass) {
      mat.twoSidedLighting = true;
      mat.metallic = 0;
      mat.roughness = 0.96;
      mat.metallicF0Factor = 0.28;
    }
    const tint = (grass || source.instanceColor) && new Float32Array(matrices.length / 4);
    mesh.thinInstanceSetBuffer('matrix', matrices, 16, false);
    if (!glass) shadowBatch(mesh, matrices, bounds);
    // Compaction reassigns slots. Static instances need their own current
    // transform as history, never the previous occupant of that slot.
    if (trackStatic) mesh.thinInstanceSetBuffer('previousMatrix', matrices, 16, false);
    if (tint) mesh.thinInstanceSetBuffer('color', tint, 4, false);
    const lod = source.userData.instanceLOD;
    function select(x, y, reach, view) {
      let changed = false;
      const src = source.instanceMatrix.array;
      let count = 0;
      for (let i = 0; i < source.count; i++) {
        const j = 16 * i;
        // The source packs nested subsets for three distance bands. Do
        // not upload all 18,000 slots out to the largest radius.
        if (grass) {
          const limit = geo.attributes.grassReach.array[i] + 2;
          if ((src[j + 12] - x) ** 2 + (src[j + 14] + y) ** 2 > limit * limit) continue;
        }
        if (lod) {
          const d2 = (src[j + 12] - x) ** 2 + (-src[j + 14] - y) ** 2;
          if (d2 > reach ** 2 || lod.near !== d2 < lod.distance ** 2) continue;
        }
        if (bounds) {
          if (view?.skip(src, j, bounds, !glass)) continue;
          if (count < previous && selected[count] === i) {
            count++;
            continue;
          }
          selected[count] = i;
          changed = true;
        }
        matrices.set(src.subarray(j, j + 16), 16 * count);
        matrices[count * 16 + 12] += 116;
        matrices[count * 16 + 13] -= 15;
        matrices[count * 16 + 14] += 188;
        if (grass) {
          grassTint(tint, count * 4, src[j + 12], src[j + 14]);
        } else if (tint) {
          tint.set(source.instanceColor.array.subarray(i * 3, i * 3 + 3), count * 4);
          tint[count * 4 + 3] = 1;
        }
        count++;
      }
      if (bounds && !changed && previous === count) return count;
      previous = count;
      mesh.setEnabled(count > 0);
      // Scene.isReady checks disabled meshes too. Keep the instance shader
      // layout when a bucket empties. setEnabled(false) suppresses the draw.
      mesh.thinInstanceCount = Math.max(1, count);
      if (count) {
        mesh.thinInstanceBufferUpdated('matrix');
        if (trackStatic) mesh.thinInstanceBufferUpdated('previousMatrix');
        if (tint) mesh.thinInstancePartialBufferUpdate('color', count, 0);
        if (!grass) mesh.thinInstanceRefreshBoundingInfo();
      }
      return count;
    }
    groups.push({ mesh, tree, leaves, select, clip: !!bounds, near: lod?.near });
  }
  return groups;
}

export function rig(scene, pilot, texture) {
  const { instances, start } = pilot;
  const plants = pilot.integral
    ? [
        ...templates(
          scene,
          instances.filter((m) => !m.name.startsWith('tree-')),
          texture,
          pilot.riveraTrial,
          pilot.trackStatic
        ),
        ...grove(scene, pilot, texture),
      ]
    : templates(scene, instances, texture);
  const chassis = new TransformNode('Player', scene);
  chassis.rotationQuaternion = Quaternion.Identity();
  const wheels = [];
  const trails = tyreTrails(scene, pilot.ground, start.axles);
  const debris = pilot.integral ? crashEffects(chassis) : null;
  const mist = pilot.integral ? wheelMist(scene, chassis, start.axles, pilot.ground) : null;
  for (const axle of [-1, 1])
    for (const side of [-1, 1]) {
      const node = new TransformNode('Axle', scene);
      node.parent = chassis;
      node.position.set(axle * start.axles[0], start.radius, side * start.axles[1]);
      wheels.push({ node, axle, side });
    }
  function parent(mesh) {
    if (mesh.name === 'wheel' || mesh.name === 'hub') {
      wheels.forEach(({ node }, i) => {
        const part = i ? mesh.createInstance(mesh.name + i) : mesh;
        part.parent = node;
      });
    } else mesh.parent = chassis;
  }
  let lastX = Infinity,
    lastY = Infinity,
    lastLevel,
    highView,
    near,
    far,
    sky;
  const shadowFocus = new Vector3();
  const up = new Vector3(),
    focus = new Vector3();
  const floor = Plane.FromPositionAndNormal(Vector3.Zero(), Vector3.Down());
  function place(player, clock, level, observer = player) {
    const { x, y, z, roll, heading, pitch, steer, distance } = player;
    chassis.position.set(x + 116, z - 15, 188 - y);
    weatherCar(scene, clock, player.wet);
    const film = roadFilm(scene);
    film.damage = player.damage;
    film.centerX = x + 116;
    film.centerZ = 188 - y;
    film.heading = heading;
    film.speed = Math.abs(player.speed ?? 0);
    film.front = player.frontLoad ?? 0.5;
    film.side = player.lateralLoad ?? 0;
    film.stopping = Number(!!player.braking);
    pilot.hero?.suspend?.(player);
    trails(player, clock);
    mist?.(player, clock);
    debris?.(player, clock);
    // The dome follows continuously, independently of the 3 m tile updates.
    if (pilot.integral) {
      sky ??= scene.getMeshByName('sky');
      sky?.position.set(observer.x + 116, observer.z - 15, 188 - observer.y);
    }
    vehicleRotation(chassis.rotationQuaternion, roll, heading, pitch);
    for (const { node, side, axle } of wheels) {
      const corner = (axle > 0 ? 0 : 2) + (side < 0 ? 0 : 1);
      node.position.y =
        start.radius -
        axle * side * (player.wheelTwist ?? 0) +
        (player.wheelAir?.[corner] ?? 0) -
        0.043 * (player.damage?.flats[corner] ?? 0);
      node.rotation.y = (axle > 0 ? (player.wheelAngle ?? steer * 0.43) : 0) + (side < 0 ? Math.PI : 0);
      const spin = axle < 0 ? (player.rearDistance ?? distance) : (player.frontDistance ?? distance);
      node.rotation.z = (-side * spin) / start.radius;
    }
    pilot.hero?.calipers?.();
    Vector3.Down().rotateByQuaternionToRef(chassis.rotationQuaternion, up);
    focus.set(observer.x + 116, observer.z - 15, 188 - observer.y);
    shadowFocus.copyFrom(focus);
    if (observer.mode === 'walk' || observer.mode === 'drone') {
      // Use the terrain beneath the observer, never the altitude of the
      // camera or the pitch of an abandoned vehicle across the district.
      const surface = wheelPose(pilot.ground, observer.x, observer.y, 0);
      shadowFocus.y = surface.z - 15;
      const east = Math.tan(surface.pitch);
      const south = -Math.tan(surface.roll) / Math.cos(surface.pitch);
      floor.normal.set(east, -1, south).normalize();
      floor.d = -(floor.normal.x * focus.x + floor.normal.y * (surface.z - 15) + floor.normal.z * focus.z);
    } else {
      floor.normal.copyFrom(up);
      floor.d = -Vector3.Dot(up, chassis.position);
    }
    pilot.riveraModels?.sway(clock);
    pilot.fitted?.sway(clock);
    const above = focus.y - shadowFocus.y > 14;
    const refresh =
      above !== highView || lastLevel !== level || (observer.x - lastX) ** 2 + (observer.y - lastY) ** 2 >= 9;
    if (refresh) {
      const deferFar = pilot.deferStatic && pilot.actors && lastLevel !== undefined;
      highView = above;
      lastX = observer.x;
      lastY = observer.y;
      lastLevel = level;
      pilot.grass?.update({ x: observer.x, y: observer.z, z: -observer.y });
      pilot.store?.select(observer.x, observer.y);
      pilot.fitted?.select(observer.x, observer.y, pilot.deferStatic);
      pilot.architecture?.select(observer.x, observer.y);
      near = pilot.riveraModels?.select(observer.x, observer.y) ?? 0;
      far = 0;
      for (const p of plants) {
        const select = deferFar && p.countFar ? p.countFar : p.select;
        const count = select(observer.x, observer.y, [100, 148, 204, 245, 148][level]);
        if (p.leaves) {
          if (p.near) near += count;
          else far += count;
        }
      }
    }
    for (let i = 0; i < plants.length; i++) {
      const p = plants[i];
      if (p.sway) {
        p.sway(clock);
        continue;
      }
      if (p.leaves) {
        const phase = Math.floor(i / 2) * 2.3;
        p.mesh.position.x = 0.042 * Math.sin(clock * 1.4 + phase) + 0.015 * Math.sin(clock * 3.6 + phase);
        p.mesh.position.z = 0.026 * Math.cos(clock * 1.71 + phase);
      }
    }
    return refresh;
  }
  return {
    place,
    // Use the last LOD anchor but the final camera, including rotations
    // without translation. Always repack from immutable survey transforms.
    submitStatic(view) {
      if (!Number.isFinite(lastX)) return;
      for (const p of plants) if (p.clip) p.select(lastX, lastY, [100, 148, 204, 245, 148][lastLevel], view);
      pilot.riveraModels?.submit(view);
      pilot.fitted?.submit(view);
    },
    prepareTrails: trails.prepare,
    prepareMist: mist?.prepare,
    parent,
    floor,
    focus,
    shadowFocus,
    center: chassis.position,
    stats: () => ({ nearTrees: near, farTrees: far }),
  };
}

export function visibility(scene, staticMeshes, shadow, mirror, integral = false, options) {
  if (integral) return streaming(scene, staticMeshes, shadow, mirror, options);
  const tiles = staticMeshes.map((mesh) => {
    mesh.freezeWorldMatrix();
    return { mesh, box: mesh.getBoundingInfo().boundingBox };
  });
  const reflection = scene.meshes.filter(
    (m) =>
      !['ground', 'road', 'road_concrete', 'contact', 'mark', 'npc-contact'].includes(m.name) &&
      !m.name.startsWith('npc-lamp') &&
      !m.name.startsWith('hub')
  );
  const casters = shadow.getShadowMap().renderList.slice();
  const byMesh = new Map(tiles.map((t) => [t.mesh, t.box]));
  const distance = (box, x, z) =>
    Math.hypot(
      Math.max(0, box.minimumWorld.x - x, x - box.maximumWorld.x),
      Math.max(0, box.minimumWorld.z - z, z - box.maximumWorld.z)
    );
  let active = 0;
  function select(center, level) {
    const range = [105, 157, 218][level],
      { x, z } = center;
    active = 0;
    for (const { mesh, box } of tiles) {
      const d = distance(box, x, z);
      mesh.setEnabled(d <= range);
      if (d <= range) active++;
    }
    const local = (mesh, r) => !byMesh.has(mesh) || distance(byMesh.get(mesh), x, z) < r;
    shadow.getShadowMap().renderList = casters.filter((m) => local(m, 52));
    mirror.renderList = reflection.filter((m) => local(m, [39, 63, 95][level]));
  }
  return { select, stats: () => ({ tiles: tiles.length, activeTiles: active }) };
}
