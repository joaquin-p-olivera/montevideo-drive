import { vehicleAccess } from './vehicle-access.js';
import { skinMesh, eyelids } from './people.js';
// GE owns the articulated pose, camera sweeps, door checks and collision
// solver. Babylon receives the same geometry once, then joint transforms.
import { Mesh, TransformNode, VertexData, Quaternion, PBRMaterial } from '@babylonjs/core';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { playerMotion, secondaryMotion } from './player-motion.js';
import { OnFoot } from '../on-foot.mjs';
import { Drone, Input } from '../controllers.mjs';
import { createAvatar } from '../foot-avatar.mjs';
import { MAX_SPEED } from '../foot-interaction.mjs';

const local = (v) => [v.x + 116, v.y - 15, v.z + 188];

export function syncAvatar(scene, source, shadow, skin) {
  const surface = new PBRMaterial(source.name + ' cloth', scene);
  surface.metallic = 0;
  surface.roughness = 0.84;
  const joints = [];
  function add(src, parent) {
    const draw = src.isMesh && (!skin || src.name === 'foot-contact');
    const obj = draw ? new Mesh(src.name, scene) : new TransformNode(src.name, scene);
    obj.parent = parent;
    obj.rotationQuaternion = Quaternion.Identity();
    const joint = { src, obj };
    joints.push(joint);
    if (draw) {
      const { position, normal, color } = src.geometry.attributes;
      const data = new VertexData();
      data.positions = position.array;
      data.normals = normal.array;
      data.indices = src.geometry.index?.array ?? Uint32Array.from({ length: position.count }, (_, i) => i);
      data.applyToMesh(obj);
      if (color) {
        const rgba = new Float32Array(color.count * 4);
        let version = -1;
        joint.recolor = () => {
          if (version === color.version) return;
          for (let i = 0; i < color.count; i++) {
            rgba[4 * i] = color.getX(i);
            rgba[4 * i + 1] = color.getY(i);
            rgba[4 * i + 2] = color.getZ(i);
            rgba[4 * i + 3] = color.itemSize === 4 ? color.getW(i) : 1;
          }
          if (version < 0) obj.setVerticesData('color', rgba, true);
          else obj.updateVerticesData('color', rgba);
          version = color.version;
        };
        joint.recolor();
      }
      if (src.name === 'foot-contact') {
        obj.material = new PBRMaterial(src.name, scene);
        obj.material.unlit = true;
        // This unlit disc has no lighting normals to rescale. Stretching it
        // on the first walking pose must not switch shader variants.
        obj.ignoreNonUniformScaling = true;
        obj.material.disableDepthWrite = true;
        obj.material.zOffset = -1;
        obj.hasVertexAlpha = true;
        joint.contact = true;
      } else {
        obj.material = color ? surface : new PBRMaterial(src.name, scene);
        obj.receiveShadows = true;
        shadow?.addShadowCaster(obj, false);
      }
    }
    for (const child of src.children) add(child, obj);
    return obj;
  }
  const root = add(source, null);
  let blink;
  if (skin) {
    const player = skinMesh(scene, skin, 'Buceo runner');
    blink = eyelids(scene, player, skin);
    player.parent = root;
    for (const bone of player.skeleton.bones)
      bone.linkTransformNode(joints.find((j) => j.src.name === bone.name).obj);
    shadow?.addShadowCaster(player, false);
  }
  const sync = (dt = 0) => {
    if (source.visible) blink?.(dt);
    // Both runtimes use right-handed axes here. The simulation is in
    // survey metres, while the Babylon camera is relative to Rivera.
    for (const { src, obj, recolor, contact } of joints) {
      obj.setEnabled(src.visible);
      if (!src.visible && obj === root) break;
      const { position: p, quaternion: q, scale: s } = src;
      if (obj === root) obj.position.set(...local(p));
      else obj.position.set(p.x, p.y, p.z);
      obj.rotationQuaternion.set(q.x, q.y, q.z, q.w);
      obj.scaling.set(s.x, s.y, s.z);
      if (contact) obj.material.alpha = src.material.opacity;
      else if (recolor) recolor();
      else if (src.isMesh && obj.material) {
        const c = src.material.color;
        obj.material.albedoColor.set(c.r, c.g, c.b);
      }
    }
  };
  sync();
  return sync;
}

// OnFoot owns visibility, physics and the camera. Give the civilian mixer a
// separate odometer so collisions, save restores and car trips never add steps.
export function playerAvatar(actor, shadow, awareness) {
  const root = actor.mesh;
  const advance = playerMotion();
  const secondary = secondaryMotion(actor);
  let time = 0;
  actor.detail(0, 0);
  shadow?.addShadowCaster(root, true);
  const mesh = { visible: false };
  const sync = () => root.setEnabled(mesh.visible);
  sync();
  function update(walker, dt) {
    const { pos, speed, grounded } = walker;
    const x = pos.x + 116,
      z = 188 - pos.y;
    const motion = advance(
      walker,
      dt,
      Math.hypot(x - root.position.x, z - root.position.z),
      awareness?.(walker, dt)
    );
    root.position.set(x, pos.z - 15, z);
    root.rotation.y = motion.playerPose.heading;
    time += dt;
    const floor = (u, v) => walker.physics.floorAt(u - 116, 188 - v) - 15;
    actor.move(time, speed < 0.05, !dt, motion, null, grounded ? floor : undefined, motion.playerPose.look);
    const stumble = walker.contacts?.stumble;
    if (stumble && grounded) actor.balance(stumble, floor, true);
    secondary(dt, motion);
  }
  return { mesh, update, sync };
}

function cameraInput(canvas, active) {
  // GE's input math without attaching a second keyboard handler to window.
  const input = Object.assign(Object.create(Input.prototype), {
    look: { dx: 0, dy: 0 },
    wheel: 0,
    keys: new Set(),
  });
  let drag;
  canvas?.addEventListener('pointerdown', (e) => {
    if (!active() || e.button !== 0) return;
    canvas.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
  });
  canvas?.addEventListener('pointermove', (e) => {
    if (drag?.id !== e.pointerId) return;
    input.look.dx += e.clientX - drag.x;
    input.look.dy += e.clientY - drag.y;
    drag.x = e.clientX;
    drag.y = e.clientY;
  });
  canvas?.addEventListener('lostpointercapture', () => {
    drag = null;
  });
  canvas?.addEventListener(
    'wheel',
    (e) => {
      if (!active()) return;
      input.wheel += Math.sign(e.deltaY);
      e.preventDefault();
    },
    { passive: false }
  );
  input.clear = () => {
    drag = null;
    input.consumeLook();
    input.wheel = 0;
  };
  return input;
}

export function createExplore({ scene, drive, ground, city, canvas, shadow, skin, player, hero, awareness }) {
  const car = drive.car;
  const foot = new OnFoot(car, city.arrays, scene, city.streetIndex);
  foot.avatar = player ? playerAvatar(player, shadow, awareness) : createAvatar({ backpack: false });
  foot.avatar.mesh.visible = false;
  const render = player ? foot.avatar.sync : syncAvatar(scene, foot.avatar.mesh, shadow, skin);
  const drone = new Drone(ground);
  // The controller works in survey metres. The actual render camera stays
  // in the rebased Babylon scene and never receives the intermediate pose.
  const forward = new Vector3();
  const camera = {
    position: new Vector3(),
    lookAt(x, y, z) {
      forward.set(x, y, z).subtractInPlace(this.position).normalize();
    },
    getWorldDirection(out) {
      return out.set(forward.x, forward.y, forward.z);
    },
  };
  const access = vehicleAccess(player, hero, foot, camera);
  const direction = new Vector3();
  let mode = 'drive',
    warning = '',
    remaining = 0,
    blending = false;
  const input = cameraInput(canvas, () => mode !== 'drive');
  const bound = (n, axis) => {
    const limit = city.size[axis] / 2 - 17;
    return Math.max(-limit, Math.min(limit, n));
  };
  function setCamera() {
    const { eye, aim } = drive.pose();
    camera.position.set(eye[0] - 116, eye[1] + 15, eye[2] - 188);
    camera.lookAt(aim[0] - 116, aim[1] + 15, aim[2] - 188);
  }
  function pose() {
    if (mode === 'drive' && !blending && !access?.active) return drive.pose();
    const eye = local(camera.position);
    camera.getWorldDirection(direction);
    return { eye, aim: [eye[0] + direction.x, eye[1] + direction.y, eye[2] + direction.z], fov: Math.PI / 3 };
  }
  function state() {
    const s = drive.state();
    if (mode === 'drone') {
      const { x, y, z } = drone.pos;
      Object.assign(s, {
        x,
        y,
        z,
        heading: drone.yaw,
        speed: drone.speed,
        edge: x !== bound(x, 0) || y !== bound(y, 1),
      });
    }
    if (mode === 'walk') {
      const { pos, heading, speed } = foot.walker;
      Object.assign(s, pos, { heading, speed, yaw: foot.camera.yaw });
    }
    return { ...s, mode, parked: car.parked, message: remaining > 0 ? warning : '' };
  }
  function pick(x, y) {
    if (access?.active || !Number.isFinite(x) || !Number.isFinite(y)) return false;
    const { heading } = state();
    x = bound(x, 0);
    y = bound(y, 1);
    drone.place(x, y, drone.minAltitude(x, y) + 58.4);
    drone.yaw = heading;
    drone.pitch = -1.08;
    mode = 'drone';
    drone.applyCamera(camera);
    input.clear();
    return true;
  }
  function toggle(key, restoring = false) {
    if (access?.active) return false;
    remaining = 0;
    input.clear();
    if (key === 'KeyC') {
      if (mode !== 'drone') {
        const { x, y, z, heading } = state();
        drone.place(x, y, Math.max(z + 25, drone.minAltitude(x, y)));
        drone.yaw = heading;
        drone.pitch = -0.49;
        drone.applyCamera(camera);
        mode = 'drone';
      } else {
        mode = car.parked ? 'walk' : 'drive';
        if (car.parked) {
          foot.camera.cancel();
          foot.camera.apply(camera, foot.walker, 0);
        }
      }
      blending = false;
      return true;
    }
    if (key !== 'KeyF' || mode === 'drone') return false;
    if (mode === 'drive') {
      if (Math.abs(car.v) <= MAX_SPEED) {
        // Even when the driver exits before the first tick, include live
        // vehicles and the coastal barriers in the passage test.
        drive.step(0, input.keys);
        setCamera();
      }
      warning = foot.exit(camera, input);
      if (!warning) {
        mode = 'walk';
        blending = false;
        access?.detach();
        if (access && !restoring) access.start(false);
        else foot.camera.apply(camera, foot.walker, 0);
      }
    } else {
      warning = foot.enter(camera);
      if (!warning) {
        mode = 'drive';
        blending = true;
        access?.start(true);
      }
    }
    remaining = warning ? 2.5 : 0;
    if (!access || (!access.active && mode === 'walk')) render();
    return !warning;
  }
  function step(dt, keys) {
    remaining -= dt;
    input.keys = keys;
    if (access?.active) {
      access.step(dt);
      return;
    }
    if (mode === 'drive') {
      drive.step(dt, keys);
      access?.drive(dt, drive.state(), drive.lights.signal);
      if (blending) {
        setCamera();
        foot.camera.blendCar(camera, car, dt);
        blending = !!foot.camera.transition;
      }
    } else if (mode === 'walk') {
      foot.update(camera, dt, input);
      render(dt);
    } else {
      // Keep a fast fly-by from tunnelling through local walls. Clamp the
      // centre inside the active raster before sampling its floor again.
      const boost = input.down('ShiftLeft', 'ShiftRight') ? 4 : 1;
      const steps = Math.max(1, Math.ceil((dt * boost * drone.speed) / 0.75));
      for (let i = 0; i < steps; i++) {
        drone.update(dt / steps, input);
        const p = drone.pos;
        p.x = bound(p.x, 0);
        p.y = bound(p.y, 1);
        p.z = Math.max(p.z, drone.minAltitude(p.x, p.y));
        drone.pitch = Math.min(1.2, Math.max(-1.45, drone.pitch));
      }
      drone.applyCamera(camera);
    }
  }
  function reset() {
    mode = 'drive';
    remaining = 0;
    blending = false;
    input.clear();
    car.parked = false;
    foot.avatar.mesh.visible = false;
    render();
    access?.seat();
    foot.camera.cancel();
    // OnFoot caches references to the active population. After a profile
    // change recapture them when opening the door for the first time.
    foot.physics?.dispose();
    foot.physics = undefined;
  }
  function snapshot() {
    const walker = car.parked ? { ...foot.walker.pos, heading: foot.walker.heading } : null;
    const view = mode === 'drone' ? { ...drone.pos, yaw: drone.yaw, pitch: drone.pitch } : null;
    return { mode: mode === 'drive' ? 'car' : mode, walker, drone: view };
  }
  function restore(saved) {
    const { walker: w, drone: d } = saved;
    if (w && toggle('KeyF', true) && ground.inside(w.x, w.y) && foot.physics.canStand(w.x, w.y)) {
      foot.walker.place(w.x, w.y, undefined, w.heading);
      foot.avatar.update(foot.walker, 0);
      foot.camera.reset(camera, foot.walker);
      foot.camera.apply(camera, foot.walker, 0);
      render();
    }
    if (saved.mode === 'drone' && d && ground.inside(d.x, d.y)) {
      pick(d.x, d.y);
      drone.pos.z = Math.max(d.z, drone.minAltitude(drone.pos.x, drone.pos.y));
      drone.yaw = d.yaw;
      drone.pitch = d.pitch;
      drone.applyCamera(camera);
    }
  }
  return {
    step,
    state,
    pose,
    toggle,
    pick,
    reset,
    snapshot,
    restore,
    listener: () => (mode === 'walk' ? foot.walker : mode === 'drone' ? drone : car),
    walker: () => (car.parked ? foot.walker : null),
  };
}
