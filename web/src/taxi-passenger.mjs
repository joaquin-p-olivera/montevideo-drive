import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createAvatar } from './foot-avatar.mjs';

const { smoothstep, lerp } = THREE.MathUtils;
const { sin, cos, atan2, hypot } = Math;
const floorAt = (g, x, y) => g.sidewalkAt?.(x, y) ?? g.roadAt?.(x, y) ?? g.heightAt(x, y);

// Six wardrobes, in the same order as the dispatcher's passenger names.
// Reuse the runner's skeleton and gait, with independently owned geometry.
const looks = [
  // jacket, trim, hair, skin, height scale
  [0x98489b, 0xf494ce, 0x43231a, 0xba7753, 0.96],
  [0x2775ae, 0x85d9fe, 0x191722, 0xd89566, 1.02],
  [0x227357, 0x8be4af, 0x827269, 0xeeae83, 0.93],
  [0xc44836, 0xff9564, 0x271b19, 0x965844, 1],
  [0xdf9c1b, 0xffde74, 0x7e4120, 0xecab76, 0.97],
  [0x4857a0, 0xb5adff, 0x4d352b, 0xc6835d, 1.04],
];

function passenger() {
  const avatar = createAvatar(),
    mesh = avatar.mesh;
  mesh.name = 'taxi-passenger';
  const joint = (name) => mesh.getObjectByName(name);
  const hips = joint('hips'),
    jacket = joint('windbreaker'),
    head = joint('head');
  const arm = joint('right-sleeve'),
    elbow = joint('right-forearm');
  const legs = ['left', 'right'].map((s) => [joint(s + '-thigh'), joint(s + '-calf'), joint(s + '-shoe')]);
  const colors = new Map([
    [0xe55938, 0],
    [0xff7850, 1],
    [0x2b191b, 2],
    [0x482727, 2],
    [0xb76b46, 3],
  ]);
  const fabric = [];
  const color = new THREE.Color();
  mesh.traverse((part) => {
    if (!part.isMesh || part.name === 'foot-contact') return;
    const attr = part.geometry.attributes.color,
      indices = [];
    for (let i = 0; i < attr.count; i++) {
      const slot = colors.get(color.fromBufferAttribute(attr, i).getHex());
      if (slot !== undefined) indices.push(i, slot);
    }
    if (indices.length) fabric.push({ attr, indices });
  });

  const cap = new THREE.Mesh(
    mergeGeometries([
      new THREE.SphereGeometry(1, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2)
        .scale(0.138, 0.116, 0.12)
        .translate(-0.012, 0.174, 0),
      new THREE.SphereGeometry(1, 14, 6).scale(0.094, 0.009, 0.1).translate(0.112, 0.18, 0),
    ]),
    new THREE.MeshStandardMaterial({ roughness: 0.87 })
  );
  cap.name = 'passenger-cap';
  cap.castShadow = cap.receiveShadow = true;
  head.add(cap);
  function dress(index) {
    const look = looks[index % looks.length];
    const palette = look.slice(0, 4).map((hex) => new THREE.Color(hex));
    for (const { attr, indices } of fabric) {
      for (let i = 0; i < indices.length; i += 2) {
        const c = palette[indices[i + 1]];
        attr.setXYZ(indices[i], c.r, c.g, c.b);
      }
      attr.needsUpdate = true;
    }
    joint('ponytail').visible = index % 2 === 0;
    cap.visible = !joint('ponytail').visible;
    cap.material.color.copy(palette[0]);
    mesh.scale.setScalar(look[4]);
  }

  function animate(walker, dt, wave, sit) {
    avatar.update(walker, dt);
    // Wave from the shoulder with a relaxed elbow, then reach down to
    // the door handle. The underlying gait resets all joint angles.
    arm.rotation.x -= wave * 1.89;
    elbow.rotation.x -= wave * 1.12;
    arm.rotation.z += wave * 0.28;
    head.rotation.z += wave * 0.09;
    if (!sit) return;
    hips.position.y = lerp(hips.position.y, 0.53, sit);
    jacket.rotation.z -= 0.56 * sit;
    head.rotation.z -= 0.18 * sit;
    arm.rotation.z += 0.75 * sit;
    elbow.rotation.z += 0.55 * sit;
    for (const [thigh, calf, shoe] of legs) {
      thigh.rotation.z = lerp(thigh.rotation.z, 1.55, sit);
      calf.rotation.z = lerp(calf.rotation.z, -1.55, sit);
      shoe.rotation.z = lerp(shoe.rotation.z, 0, sit);
    }
  }
  return { mesh, dress, animate };
}

// Pin sprites have constant angular size, ordinary depth testing and no
// dependency on a DOM, fonts or downloaded icons. One waving figure and
// one chequered flag. Texture rows run from bottom to top.
function pinTexture(pickup) {
  const size = 96,
    data = new Uint8Array(size * size * 4);
  const ink = [19, 31, 42],
    accent = pickup ? [255, 207, 51] : [85, 226, 186];
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++) {
      const x = i - 47.5,
        y = j - 54;
      const edge = Math.max(39 - hypot(x, y), Math.min((y + 53) * 0.55 - Math.abs(x), -y - 21));
      if (edge <= 0) continue;
      const glyph = pickup
        ? hypot(x, y - 13) < 8 ||
          (Math.abs(x) < 10 && y <= 3 && y > -17) ||
          (x > 4 && x < 23 && Math.abs(y - x + 6) < 5) ||
          (x < 0 && x > -17 && Math.abs(y - x - 5) < 5)
        : (x > -18 && x < -13 && y > -21 && y < 20) ||
          (x >= -13 &&
            x < 19 &&
            y >= -5 &&
            y < 19 &&
            (Math.floor((x + 13) / 8) + Math.floor((y + 5) / 8)) % 2 === 0);
      const k = 4 * (j * size + i);
      data.set(edge < 3 || glyph ? ink : accent, k);
      data[k + 3] = Math.round(Math.min(1, edge) * 255);
    }
  const map = new THREE.DataTexture(data, size, size);
  map.colorSpace = THREE.SRGBColorSpace;
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

function stopMarker(ground) {
  const mesh = new THREE.Group();
  mesh.name = 'taxi-stop';
  const pins = [true, false].map((pickup) => {
    const pin = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: pinTexture(pickup),
        depthWrite: false,
        toneMapped: false,
        sizeAttenuation: false,
      })
    );
    pin.name = pickup ? 'taxi-pickup' : 'taxi-dropoff';
    pin.scale.set(0.057, 0.057, 1);
    pin.center.set(0.5, 0);
    pin.userData.noAO = true;
    mesh.add(pin);
    return pin;
  });
  // Four corner brackets mark the parking space. Drape each vertex on
  // the local road triangles so that a sloping stop stays on the pavement.
  const corners = [];
  for (const f of [-1, 1])
    for (const r of [-1, 1]) {
      for (const [a, b] of [
        [2.7, 1.26],
        [1.83, 1.26],
        [2.7, 1.15],
        [2.7, 1.15],
        [1.83, 1.26],
        [1.83, 1.15],
        [2.7, 1.15],
        [2.59, 1.15],
        [2.7, 0.63],
        [2.7, 0.63],
        [2.59, 1.15],
        [2.59, 0.63],
      ]) {
        corners.push([a * f, b * r]);
      }
    }
  const geometry = new THREE.BufferGeometry();
  const points = new THREE.BufferAttribute(new Float32Array(corners.length * 3), 3);
  geometry.setAttribute('position', points);
  const outline = new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0.87,
      depthWrite: false,
      toneMapped: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    })
  );
  outline.userData.noAO = true;
  mesh.add(outline);

  function place(stop, pickup) {
    const c = cos(stop.heading),
      s = sin(stop.heading);
    pins[0].visible = pickup;
    pins[1].visible = !pickup;
    const pin = pins[pickup ? 0 : 1];
    const { x, y } = stop.curb;
    pin.position.set(x, floorAt(ground, x, y) + 2.16, -y);
    outline.material.color.setHex(pickup ? 0xffcf33 : 0x55e2ba);
    corners.forEach(([a, b], i) => {
      const u = stop.x + c * a + s * b,
        v = stop.y + s * a - c * b;
      points.setXYZ(i, u, (ground.roadAt?.(u, v) ?? ground.heightAt(u, v)) + 0.045, -v);
    });
    points.needsUpdate = true;
    geometry.computeBoundingSphere();
  }
  return { mesh, place };
}

// Choose the longer clear stretch of sidewalk after alighting.
function departure(ground, stop, cars) {
  const { x, y } = stop.curb;
  let best = 0;
  for (const side of [-1, 1]) {
    let z = floorAt(ground, x, y);
    for (let i = 1; i <= 20; i++) {
      const d = 0.25 * i * side,
        u = x + cos(stop.heading) * d,
        v = y + sin(stop.heading) * d;
      const next = floorAt(ground, u, v);
      if (
        !Number.isFinite(next) ||
        next < 0 ||
        Math.abs(next - z) > 0.22 ||
        ground.roofAt?.(u, v) > 0 ||
        ground.inside?.(u, v) === false ||
        ground.roadAt?.(u, v) != null ||
        cars?.some((o) => hypot(o.x - u, o.y - v) < o.radius + 0.3)
      )
        break;
      if (Math.abs(d) > Math.abs(best)) best = d;
      z = next;
    }
  }
  return best;
}

export function createTaxiPassenger({ scene, ground, car }) {
  const walker = { pos: { x: 0, y: 0, z: 0 }, speed: 0, heading: 0, grounded: true, verticalSpeed: 0 };
  let rider,
    marker,
    previous,
    previousJob,
    style,
    elapsed = 0,
    walkAway = 0,
    lastWave = 0;
  function update({ phase, job, progress = 0, index = 0 }, dt = 0) {
    if (!job || phase === 'idle' || phase === 'cancelled') {
      if (rider) rider.mesh.visible = marker.mesh.visible = false;
      previous = null;
      lastWave = 0;
      return;
    }
    if (!rider) {
      rider = passenger();
      marker = stopMarker(ground);
      scene.add(rider.mesh, marker.mesh);
    }
    const changed = previous !== phase || previousJob !== job;
    if (changed) {
      previous = phase;
      previousJob = job;
      elapsed = 0;
      if (style !== index) {
        rider.dress(index);
        style = index;
      }
      marker.mesh.visible = phase === 'pickup' || phase === 'ride';
      if (marker.mesh.visible)
        marker.place(phase === 'pickup' ? job.pickup : job.dropoff, phase === 'pickup');
      if (phase === 'complete') walkAway = departure(ground, job.dropoff, car.vehicles);
    }
    elapsed += dt;
    if (phase === 'ride') {
      rider.mesh.visible = false;
      return;
    }
    const stop = phase === 'pickup' || phase === 'boarding' ? job.pickup : job.dropoff;
    const curb = stop.curb;
    let x = curb.x,
      y = curb.y,
      speed = 0,
      wave = 0,
      sit = 0;
    let heading = atan2(stop.y - y, stop.x - x);
    if (phase === 'pickup') {
      // Hold up a hand, pausing naturally between waves.
      const t = (elapsed + 0.6) % 4.6;
      lastWave = wave = (1 - smoothstep(t, 2.4, 3)) * smoothstep(t, 0, 0.5) * (0.95 + 0.08 * sin(t * 9));
    } else if (phase === 'complete') {
      const distance = Math.min(Math.abs(walkAway), elapsed * 1.4);
      heading = stop.heading + (walkAway < 0 ? Math.PI : 0);
      x += distance * cos(heading);
      y += distance * sin(heading);
      speed = distance < Math.abs(walkAway) ? 1.4 : 0;
    } else {
      // Use the actual stopped pose. Some one-way roads have their only
      // available sidewalk on the left, so choose the nearest rear door.
      const c = cos(car.heading),
        s = sin(car.heading);
      const side = (x - car.pos.x) * s - (y - car.pos.y) * c > 0 ? 1 : -1;
      const width = car.vehicleShape?.width ?? 0.89;
      const along = -0.27 * (car.vehicleShape?.half ?? 2.3);
      const doorX = car.pos.x + c * along + s * side * (width + 0.36);
      const doorY = car.pos.y + s * along - c * side * (width + 0.36);
      const dx = doorX - x,
        dy = doorY - y;
      const enter = phase === 'boarding';
      const u = THREE.MathUtils.clamp(enter ? progress : 1 - progress, 0, 1);
      if (enter) wave = lastWave * (1 - smoothstep(u, 0, 0.16));
      const t = Math.min(1, u / 0.65);
      const approach = t * t * (3 - 2 * t);
      // Duck beneath the roof before sliding into the rear seat. The
      // existing body shell occludes the passenger once seated.
      sit = smoothstep(u, 0.63, 0.91);
      const inward = smoothstep(u, 0.77, 1) * (width - 0.06);
      x += dx * approach - s * side * inward;
      y += dy * approach + c * side * inward;
      speed = (hypot(dx, dy) * 6 * t * (1 - t)) / (2.5 * 0.65);
      const direction = atan2(enter ? dy : -dy, enter ? dx : -dx);
      const delta = car.heading - direction;
      heading = direction + atan2(sin(delta), cos(delta)) * smoothstep(u, 0.58, 0.95);
    }
    rider.mesh.visible = true;
    const turn = heading - walker.heading;
    walker.heading =
      changed && phase !== 'boarding' && phase !== 'complete'
        ? heading
        : walker.heading + atan2(sin(turn), cos(turn)) * (1 - Math.exp(-12 * dt));
    walker.speed = speed;
    walker.pos.x = x;
    walker.pos.y = y;
    if (changed || phase !== 'pickup') walker.pos.z = floorAt(ground, x, y);
    rider.animate(walker, dt, wave, sit);
  }
  return { update };
}
