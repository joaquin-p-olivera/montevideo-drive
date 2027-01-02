import { catalog } from './cast.js';
import { loadCivilian } from './civilian.js';
import { socialRig } from './social.js';
import { rejoin } from './impact.js';
import { walkPose } from '../walk-cycle.mjs';

// Only change topology. Keep one skeleton, atlas and motion clock through
// both boundaries. The return trip uses a different threshold to avoid chatter.
export function urbanLevel(distance, previous) {
  if (distance >= (previous === 2 ? 38 : previous === undefined ? 40 : 42)) return 2;
  if (distance >= (previous === 0 ? 16 : previous === undefined ? 15 : 14)) return 1;
  return 0;
}

export function ragdollTrial(params) {
  return params.get('test') === '1' && params.get('ragdoll') === '1';
}

export async function urbanCast(scene, shadow, params = new URLSearchParams(globalThis.location?.search)) {
  const get = await catalog(scene);
  const looks = new Map();
  async function load(index, name = 'urban-' + index, backpack = true) {
    if (!looks.has(index)) looks.set(index, get(index));
    const look = await looks.get(index);
    // The cached F08 outfit also dresses pedestrians. Only override this instance.
    const { entry } = look;
    const actor = await loadCivilian(scene, name, null, {
      ...look,
      entry: backpack ? entry : { ...entry, wear: entry.wear.filter((item) => item !== 'pack') },
      manual: true,
    });
    actor.mesh.setEnabled(false);
    return actor;
  }
  const cast = roster(load, shadow, scene, ragdollTrial(params));
  // F08 shares the atlas and packed data, never the NPC slot or its skeleton.
  cast.loadPlayer = ({ backpack = false } = {}) => load(4, 'player', backpack);
  return cast;
}

export function roster(load, shadow, scene, enableMotors = false) {
  const identity = new WeakMap(),
    pool = [],
    replaced = new Set(),
    active = new Map();
  // J should keep framing the same walker when another passes closer.
  const portraits = [null, null];
  let serial = 0,
    loading = 0,
    encounter;
  const failed = new Set(),
    pending = new Set();
  function reserve(person) {
    if (!identity.has(person)) {
      // A complete permutation before repeating. Never use the packed index
      // (changes with culling) or the density-filtered population index.
      identity.set(person, serial++);
    }
    return identity.get(person);
  }
  function acquire(index) {
    const slot = { index };
    pool.push(slot);
    loading++;
    const job = load(index)
      .then((actor) => {
        slot.actor = actor;
        actor.mesh.setEnabled(false);
      })
      .catch((error) => {
        failed.add(index);
        pool.splice(pool.indexOf(slot), 1);
        console.warn('Urban pedestrian unavailable', index, error);
      })
      .finally(() => {
        loading--;
        pending.delete(job);
      });
    pending.add(job);
    return slot;
  }
  function release(slot) {
    if (slot.shadow) shadow?.removeShadowCaster(slot.actor.mesh, true);
    slot.actor?.mesh.setEnabled(false);
    slot.shadow = false;
    slot.walker = slot.info = null;
    slot.lod = slot.last = undefined;
    slot.motor = slot.trail = null;
  }
  function update(people, eye, time, level) {
    const poses = people.torso.instanceMatrix.array,
      feet = people.feet.instanceMatrix.array;
    const visible = new Map();
    replaced.clear();
    for (let i = 0; i < people.torso.count; i++) {
      const walker = people.people[people._packed[i]],
        k = i * 16;
      const distance = Math.hypot(poses[k + 12] - eye.x, poses[k + 14] + eye.y);
      if (distance > 105) {
        replaced.add(i);
        continue;
      }
      const id = reserve(walker),
        index = (16 + id * 13) % 32;
      if (failed.has(index)) continue;
      visible.set(walker, { i, id, index, distance, hit: people.reactions?.get(walker)?.hit });
      replaced.add(i);
    }
    for (const [p, slot] of active)
      if (!visible.has(p)) {
        active.delete(p);
        release(slot);
      }
    const order = [...visible.entries()].sort(
      ([, a], [, b]) => Number(!!b.hit) - Number(!!a.hit) || a.distance - b.distance
    );
    let close = 0,
      driven = 0;
    const pairs = new Map();
    for (const [walker, info] of order) {
      const { i, index, distance, hit } = info;
      let slot = active.get(walker);
      if (!slot) {
        slot = pool.find((s) => !s.walker && s.index === index);
        if (!slot && loading < 3) slot = acquire(index);
        if (!slot) continue;
        slot.walker = walker;
        active.set(walker, slot);
      }
      const a = slot.actor;
      if (!a) continue;
      const mesh = a.mesh;
      mesh.setEnabled(true);
      const { floor, yaw } = walkPose(walker, poses, feet, i);
      mesh.position.set(poses[i * 16 + 12] + 116, floor - 15, poses[i * 16 + 14] + 188);
      mesh.scaling.setAll(walker.scale);
      const lod = urbanLevel(distance, slot.lod);
      // The turn is timed by the simulation. Keep its root continuous even
      // when the rig is sampled less frequently than the visible position.
      if (walker.pivot) mesh.rotation.y = yaw;
      const detailed = (distance < 16 || !!hit) && close < [2, 4, 6, 8, 4][level];
      if (detailed) close++;
      if (!!slot.shadow !== detailed) {
        if (detailed) shadow?.addShadowCaster(mesh, true);
        else shadow?.removeShadowCaster(mesh, true);
        slot.shadow = detailed;
      }
      const changed = slot.last === undefined || time < slot.last;
      const response = people.reactions?.get(walker);
      const idle = response?.stopped ?? walker.pause > 0;
      const balance = response?.encounter?.balance;
      const event = hit ?? balance;
      // Vehicle impacts already sort first. Bound the extra solver work
      // independently of the graphics preset or the number of visible NPCs.
      if (enableMotors && event && a.motors && distance < 16 && driven < 4) {
        driven++;
        mesh.rotation.y = yaw;
        if (changed || slot.motor?.event !== event) slot.motor = a.motors(event);
        slot.motor.begin(hit ? time - hit.time : balance.age);
      } else slot.motor = null;
      if (response) response.ragdoll = !!slot.motor;
      if (detailed || balance || slot.motor) {
        mesh.rotation.y = yaw;
        slot.mesh = mesh;
        const visual = rejoin(slot, walker, hit, time, people.supportHeight);
        a.move(time, visual !== walker || idle, changed, visual, response, people.supportHeight);
        a.fall(time, hit, people.supportHeight, people.barriers, people.impactVehicles, slot.motor);
        slot.last = time;
        if (walker.social && !hit && !(enableMotors && balance)) pairs.set(walker.pair, slot);
      } else if (
        changed ||
        slot.lod !== lod ||
        slot.detailed ||
        (walker.pivot && lod === 0) ||
        time - slot.last >= 1 / (lod === 2 ? 10 : 20)
      ) {
        mesh.rotation.y = yaw;
        a.move(time, idle, changed, walker, response);
        slot.last = time;
      }
      if (!hit && balance) a.balance(balance, people.supportHeight, false, slot.motor);
      slot.motor?.finish(people);
      if (slot.lod !== lod) a.detail(distance, lod);
      Object.assign(slot, { lod, detailed, info });
    }
    for (let i = 0; i < portraits.length; i++) {
      if (active.get(portraits[i])?.info?.distance < 16) continue;
      portraits[i] = order.find(
        ([p, info]) => info.distance < 14 && active.get(p)?.actor && !portraits.includes(p)
      )?.[0];
    }
    let interacting = false;
    for (const [id, first] of pairs) {
      const second = pairs.get(-id);
      if (id <= 0 || !second) continue;
      for (const s of [first, second]) {
        s.social ??= socialRig(s.actor, s.actor.motionKey);
        const r = people.reactions?.get(s.walker);
        if (!r?.priority && !r?.startle && Math.abs(r?.turn ?? 0) < 0.03)
          s.social?.listen(s.walker.social - s.walker.pause);
      }
      if (first.social && second.social) {
        encounter ??= first.social.create(scene);
        encounter.pose(first.social, second.social, first.walker);
        interacting = true;
        break;
      }
    }
    if (!interacting) encounter?.hide();
  }
  return {
    enableMotors,
    replaced,
    cameras: portraits.map((_, i) => (mode) => active.get(portraits[i])?.actor?.camera(mode)),
    restoreShadows() {
      for (const slot of active.values()) if (slot.shadow) shadow?.addShadowCaster(slot.actor.mesh, true);
    },
    get visibleCount() {
      let count = 0;
      for (const slot of active.values()) if (slot.info) count++;
      return count;
    },
    update,
    seed: (people) => people.forEach(reserve),
    ready: () => Promise.all([...pending]),
    snapshot: () =>
      [...active.values()]
        .filter((s) => s.info && s.walker && s.actor)
        .map(({ info, actor, lod }) => {
          const { x, y, z } = actor.mesh.position;
          return {
            id: info.id,
            key: actor.entry.key,
            name: actor.entry.name,
            lod,
            x: x - 116,
            y: 188 - z,
            z: y + 15,
            distance: info.distance,
            mesh: actor.mesh.uniqueId,
            triangles: actor.stats?.().triangles,
          };
        }),
  };
}
