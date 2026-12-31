import {
  Mesh,
  MeshBuilder as B,
  Quaternion as Q,
  Vector3 as V,
  StandardMaterial,
  Color3,
} from '@babylonjs/core';
import { loadCivilian } from './civilian.js';
import { catalog } from './cast.js';

// Return a separate, stationary scene node. The route controller still owns
// the walking version, so neither its odometer nor its pose is overwritten.
export async function restingRicardo(scene) {
  const get = await catalog(scene);
  const look = await get(27);
  if (look.entry.key !== 'm05') throw Error('Missing Ricardo in the cast');
  const actor = await loadCivilian(scene, 'resident', null, { ...look, detachedPack: true });
  const root = new Mesh('Descanso', scene);
  const cloth = new StandardMaterial('Lona', scene);
  cloth.specularColor.set(0.035, 0.035, 0.035);
  const parts = [];
  function tint(mesh, color) {
    mesh.setVerticesData(
      'color',
      Array(mesh.getTotalVertices())
        .fill([...Color3.FromHexString('#' + color).asArray(), 1])
        .flat()
    );
    parts.push(mesh);
    return mesh;
  }
  // Piped, rounded mattress with faded ticking and a compressed pillow.
  function ring(rx, h, rz) {
    return Array.from({ length: 65 }, (_, i) => {
      const a = (i * Math.PI) / 32;
      const round = (n) => Math.sign(n) * Math.pow(Math.abs(n), 0.23);
      return new V(rx * round(Math.cos(a)), h, rz * round(Math.sin(a)));
    });
  }
  const paths = [
    ring(0.91, 0.005, 0.383),
    ring(0.954, 0.032, 0.407),
    ring(0.958, 0.119, 0.41),
    ring(0.93, 0.146, 0.392),
    ring(0.86, 0.157, 0.343),
    ring(0.0001, 0.163, 0.0001),
  ];
  tint(B.CreateRibbon('Colchón', { pathArray: paths, sideOrientation: Mesh.DOUBLESIDE }, scene), '877869');
  for (const path of [paths[1], paths[2]])
    tint(B.CreateTube('Vivo', { path, radius: 0.007, tessellation: 5 }, scene), '514b46');
  for (let i = -8; i <= 8; i++)
    for (const side of [-1, 1]) {
      const x = i * 0.101;
      const seam = tint(B.CreateBox('Raya', { width: 0.013, height: 0.002, depth: 0.082 }, scene), '69605b');
      seam.position.set(x, 0.153, 0.354 * side);
      seam.rotation.x = side * 0.18;
    }
  for (let i = -8; i <= 8; i++) {
    const tick = tint(B.CreateBox('Costura', { width: 0.012, height: 0.002, depth: 0.626 }, scene), '796c60');
    tick.position.set(i * 0.101, 0.164, 0);
  }
  const pillow = tint(
    B.CreateSphere('Almohada', { diameterX: 0.46, diameterY: 0.207, diameterZ: 0.566, segments: 12 }, scene),
    '847e6b'
  );
  pillow.position.set(-0.723, 0.148, -0.01);
  const bed = Mesh.MergeMeshes(parts, true, true);
  bed.parent = root;
  bed.material = cloth;
  bed.receiveShadows = true;
  actor.mesh.parent = root;
  actor.mesh.position.set(0.864, 0.325, 0);
  actor.mesh.rotation.z = Math.PI / 2;
  const pack = actor.accessories.find((m) => m.parent.name === 'Bip01 Spine2');
  pack.parent = root;
  pack.rotationQuaternion = Q.RotationAxis(V.Up(), Math.PI / 2);
  pack.position.set(-0.4, -1.014, -0.79);
  const nodes = new Map(actor.assets.transformNodes.map((n) => [n.name, n]));
  const bone = (name) => nodes.get('Bip01 ' + name);
  const point = (node) => node.computeWorldMatrix(true).getTranslation();
  function aim(name, tip, dir) {
    const joint = bone(name);
    const inverse = joint.parent.computeWorldMatrix(true).clone().invert();
    const local = (v) => V.TransformNormal(v, inverse).normalize();
    const from = local(point(bone(tip)).subtract(point(joint)));
    const q = Q.FromUnitVectorsToRef(from, local(new V(...dir)), Q.Identity());
    joint.rotationQuaternion.copyFrom(q.multiply(joint.rotationQuaternion));
  }
  actor.pose('wait', 0);
  // Hold the closed frame of the source blink without freezing the whole idle clip.
  const wait = actor.assets.animationGroups.find((g) => g.name === 'wait');
  for (const { animation, target } of wait.targetedAnimations) {
    if (target.name.includes('EyeBlink')) target[animation.targetProperty].copyFrom(animation.evaluate(14));
  }
  for (const side of ['L ', 'R ']) {
    const d = side === 'R ' ? 1 : -1;
    aim(side + 'Thigh', side + 'Calf', d > 0 ? [1, 0.54, 0.15] : [1, 0.035, -0.14]);
    aim(side + 'Calf', side + 'Foot', d > 0 ? [1, -0.884, -0.12] : [1, -0.26, 0.09]);
    aim(side + 'UpperArm', side + 'Forearm', [1, d > 0 ? -0.21 : -0.29, 0.37 * d]);
    aim(side + 'Forearm', side + 'Hand', d > 0 ? [0.16, 1, -0.37] : [1, -0.017, 0.045]);
    aim(side + 'Hand', side + 'Finger2', d > 0 ? [0.5, 0.29, -1] : [1, -0.25, 0.06]);
  }
  aim('Head', 'MUpperLip', [0.43, 1, 0.82]);
  const chest = bone('Spine2'),
    neutral = chest.scaling.clone();
  function sample(t, distance = 0) {
    const breath = 0.014 * Math.sin(t * 1.39);
    chest.scaling.copyFrom(neutral).scaleInPlace(1 + breath);
    actor.detail(distance);
  }
  return { root, actor, bed, pack, sample };
}
