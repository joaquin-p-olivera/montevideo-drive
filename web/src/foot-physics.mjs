// Local east/north metres. Position is at the feet, not the capsule centre.
const RADIUS = 0.31,
  HALF_HEIGHT = 0.88,
  STEP_UP = 0.24,
  GRAVITY = 9.81;
const rim = Array.from({ length: 8 }, (_, i) => [
  RADIUS * Math.cos((i * Math.PI) / 4),
  RADIUS * Math.sin((i * Math.PI) / 4),
]);

// Rapier uses Y up. Only nearby proxies enter this small query world.
// The floor is a local support plane. Actual changes in elevation come from
// the same triangle/raster sampler used by the JS fallback.
function capsule(R) {
  const world = new R.World({ x: 0, y: -GRAVITY, z: 0 });
  const body = world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased());
  const shape = world.createCollider(R.ColliderDesc.capsule(HALF_HEIGHT - RADIUS, RADIUS), body);
  const skin = 0.004;
  const ground = world.createCollider(R.ColliderDesc.cuboid(2, 0.5, 2));
  const controller = world.createCharacterController(skin);
  controller.setSlideEnabled(true);
  const boxes = [];
  return {
    move(pos, floor, cars, dx, dy, dz, dt) {
      body.setTranslation({ x: pos.x, y: pos.z + HALF_HEIGHT, z: -pos.y }, true);
      // Leave 5 mm beyond skin to avoid spurious lateral normals on level ground.
      ground.setTranslation({ x: pos.x, y: floor - 0.5 - skin - 0.005, z: -pos.y });
      for (let i = 0; i < cars.length; i++) {
        const car = cars[i];
        const box = (boxes[i] ??= world.createCollider(R.ColliderDesc.cuboid(1, 1, 1)));
        box.setHalfExtents({ x: car.half, y: 2, z: car.width });
        box.setTranslation({ x: car.x, y: floor + 1, z: -car.y });
        box.setRotation({ x: 0, y: Math.sin(car.heading / 2), z: 0, w: Math.cos(car.heading / 2) });
      }
      while (boxes.length > cars.length) world.removeCollider(boxes.pop(), false);
      world.timestep = dt;
      world.step();
      controller.computeColliderMovement(shape, { x: dx, y: dz, z: -dy });
      const m = controller.computedMovement();
      return { dx: m.x, dy: -m.z, dz: m.y };
    },
    dispose() {
      world.free();
    },
  };
}

// Exact horizontal distance from the capsule axis to an oriented car box.
function vehicleHit(x, y, cars) {
  for (const car of cars) {
    const c = Math.cos(car.heading),
      s = Math.sin(car.heading);
    const u = (x - car.x) * c + (y - car.y) * s;
    const v = (y - car.y) * c - (x - car.x) * s;
    const a = u - Math.max(-car.half, Math.min(car.half, u));
    const b = v - Math.max(-car.width, Math.min(car.width, v));
    if (a * a + b * b < RADIUS * RADIUS) return { nx: a * c - b * s, ny: a * s + b * c };
  }
}

export function createFootPhysics({ ground, RAPIER, obstacles = () => [], parked, streetIndex }) {
  const motor = RAPIER ? capsule(RAPIER) : null;
  let verticalSpeed = 0,
    disposed = false;
  const nearby = [];
  const stairs = ground.beachStairs;
  function consider(box, x, y, margin) {
    const reach = (box.radius ?? Math.hypot(box.half, box.width)) + margin;
    if ((box.x - x) ** 2 + (box.y - y) ** 2 <= reach * reach && !(stairs && box.beachBarrier))
      nearby.push(box);
  }
  function gather(x, y, travel = 0) {
    nearby.length = 0;
    const margin = RADIUS + travel + 0.02;
    if (parked) consider(parked, x, y, margin);
    for (const box of obstacles()) consider(box, x, y, margin);
    if (stairs) for (const wall of stairs.walls) consider(wall, x, y, margin);
    // Append only the swept capsule's neighbourhood, including door and restore probes.
    streetIndex?.(nearby, x, y, margin);
  }
  function floorAt(x, y) {
    return (
      stairs?.floorAt(x, y) ?? ground.sidewalkAt?.(x, y) ?? ground.roadAt?.(x, y) ?? ground.heightAt(x, y)
    );
  }
  function solid(x, y) {
    return ground.inside?.(x, y) === false || ground.roofAt?.(x, y) > 0 || ground.heightAt(x, y) < -0.2;
  }
  function terrain(x, y, z) {
    if (!Number.isFinite(z) || solid(x, y)) return false;
    for (const [dx, dy] of rim) if (solid(x + dx, y + dy)) return false;
    // A 24 cm curb fits under the capsule. A continuous grade steeper
    // than ~38 degrees cannot be climbed in tiny frame-sized increments.
    for (let i = 0; i < 2; i++) {
      const [dx, dy] = rim[i * 2];
      if (Math.abs(floorAt(x + dx, y + dy) - floorAt(x - dx, y - dy)) > 0.48) return false;
    }
    return true;
  }
  function canStand(x, y) {
    gather(x, y);
    return terrain(x, y, floorAt(x, y)) && !vehicleHit(x, y, nearby);
  }

  function step(pos, vx, vy, jump, dt) {
    if (disposed) throw new Error('Foot physics disposed');
    let floor = floorAt(pos.x, pos.y);
    let grounded = pos.z <= floor + 0.001 && verticalSpeed <= 0;
    if (grounded && jump) {
      verticalSpeed = 4.1;
      grounded = false;
    }
    const time = Math.max(0, Math.min(0.1, dt));
    const travel = Math.hypot(vx, vy) * time;
    gather(pos.x, pos.y, travel);
    const count = Math.ceil(Math.max(time * 120, travel / 0.12));
    const h = time / Math.max(1, count);
    for (let i = 0; i < count; i++) {
      verticalSpeed -= GRAVITY * h;
      let dx = vx * h,
        dy = vy * h,
        dz = verticalSpeed * h;
      if (motor) ({ dx, dy, dz } = motor.move(pos, floor, nearby, dx, dy, dz, h));
      const hit = vehicleHit(pos.x + dx, pos.y + dy, nearby);
      if (hit) {
        const { nx, ny } = hit;
        const inward = Math.min(0, dx * nx + dy * ny) / Math.max(1e-12, nx * nx + ny * ny);
        dx -= inward * nx;
        dy -= inward * ny;
      }
      const tryMove = (x, y) => {
        const next = floorAt(x, y);
        if (next > pos.z + (grounded ? STEP_UP : 0.001) || !terrain(x, y, next) || vehicleHit(x, y, nearby))
          return false;
        pos.x = x;
        pos.y = y;
        floor = next;
        return true;
      };
      if ((dx || dy) && !tryMove(pos.x + dx, pos.y + dy)) {
        // Axis-aligned fallback slides along raster walls and shorelines.
        if (dx) tryMove(pos.x + dx, pos.y);
        if (dy) tryMove(pos.x, pos.y + dy);
      }
      pos.z += dz;
      grounded = verticalSpeed <= 0 && pos.z <= floor + (grounded ? STEP_UP : 0.001);
      if (grounded) {
        pos.z = floor;
        verticalSpeed = 0;
      }
    }
    return { grounded, verticalSpeed };
  }
  return {
    floorAt,
    canStand,
    step,
    reset() {
      verticalSpeed = 0;
    },
    dispose() {
      if (!disposed) motor?.dispose();
      disposed = true;
    },
  };
}
