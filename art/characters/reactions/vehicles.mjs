import { bindSedan } from '../../../web/src/vehicle-rig.mjs';
import { carContact, CAR_TYPES } from '../../../web/src/carmodels.js';
import {
  ImportMeshAsync,
  MeshBuilder,
  StandardMaterial,
  Color3,
  TransformNode,
  Mesh,
  DynamicTexture,
} from '@babylonjs/core';
export async function vehicles(scene, box, shadows) {
  const model = await ImportMeshAsync('/sedan.glb', scene);
  const car = model.meshes[0];
  const paint = new StandardMaterial('slate', scene);
  paint.diffuseColor = new Color3(0.07, 0.2, 0.33);
  const wheel = model.meshes.find((m) => m.name === 'wheel');
  for (const m of model.meshes.slice(1)) {
    if (m.name === 'paint') m.material = paint;
    if (m !== wheel) shadows.addShadowCaster(m);
  }
  wheel.setEnabled(false);
  const wheels = [];
  const {
    axles: [a, b],
  } = carContact(CAR_TYPES.sedan);
  for (const x of [-a, a])
    for (const side of [-1, 1]) {
      const m = wheel.clone('tire', car);
      m.setEnabled(true);
      m.position.set(x, 0.31, b * side);
      m.rotationQuaternion = null;
      m.rotation.y = side === 1 ? 0 : Math.PI;
      wheels.push(m);
    }
  const sedan = bindSedan('civil', wheels, { sharedRim: true });
  const brake = new StandardMaterial('brake', scene);
  for (const s of [-1, 1]) box(car, -2.23, 0.84, s * 0.68, 0.028, 0.094, 0.34, '#960d0b').material = brake;
  const bus = new TransformNode('bus', scene);
  const hubs = new Map();
  const cream = '#e2dfcd',
    blue = '#225471',
    glass = '#2a414c',
    black = '#232729';
  // Local origin at the front door, facing +X.
  const part = (...args) => box(bus, ...args);
  part(-3.4, 1.67, 0, 9.6, 2.62, 2.42, cream);
  part(-3.4, 2.99, 0, 9.47, 0.13, 2.29, blue);
  part(-3.4, 0.68, 0, 9.65, 0.49, 2.45, blue);
  part(-3.4, 1.14, 0, 9.63, 0.1, 2.46, '#d48446');
  for (const side of [-1, 1]) {
    for (let i = 0; i < 7; i++) part(-1 - i * 1.08, 2.09, side * 1.216, 1.01, 1.28, 0.035, glass);
    for (const x of [-6.62, -1.32]) {
      for (const [r, col, d] of [
        [0.49, black, 1.15],
        [0.31, '#8e989a', 1.25],
        [0.17, blue, 1.28],
      ]) {
        const w = MeshBuilder.CreateCylinder(
          'hub',
          { diameter: r * 2, height: 0.14, tessellation: 24 },
          scene
        );
        w.parent = bus;
        w.position.set(x, 0.49, d * side);
        w.rotation.x = Math.PI / 2;
        if (!hubs.has(col)) {
          const mat = new StandardMaterial(col, scene);
          mat.diffuseColor = Color3.FromHexString(col).toLinearSpace();
          hubs.set(col, mat);
        }
        w.material = hubs.get(col);
      }
    }
    part(1.444, 0.72, 0.84 * side, 0.04, 0.19, 0.44, '#fff4c9');
    part(1.51, 2.16, 1.32 * side, 0.17, 0.42, 0.16, black);
    part(1.31, 2.4, 1.2 * side, 0.45, 0.05, 0.42, black);
  }
  part(1.42, 1.96, 0, 0.07, 1.35, 2.3, glass);
  part(1.47, 1.96, 0, 0.04, 1.35, 0.06, black);
  part(1.47, 0.38, 0, 0.2, 0.2, 2.44, black);
  part(0, 1.49, -1.25, 1.17, 2.41, 0.02, black);
  for (let i = 0; i < 3; i++) part(0, 0.34 + i * 0.16, -1.28, 1.05, 0.055, 0.07, '#b09861');
  const board = MeshBuilder.CreatePlane('line', { width: 2.29, height: 0.33 }, scene);
  board.parent = bus;
  board.position.set(1.45, 2.81, 0);
  board.rotation.y = Math.PI / 2;
  const sign = new StandardMaterial('destination', scene);
  const tex = new DynamicTexture('rivera', { width: 512, height: 80 }, scene, false);
  tex.drawText('  104    RIVERA', 12, 60, 'bold 54px monospace', '#ffc26b', '#151c20', true);
  sign.emissiveTexture = tex;
  sign.diffuseColor = Color3.Black();
  sign.backFaceCulling = false;
  board.material = sign;
  for (const material of scene.materials.slice()) {
    const ms = bus.getChildMeshes().filter((m) => m.material === material);
    if (ms.length > 1) Mesh.MergeMeshes(ms, true, true).parent = bus;
  }
  for (const m of bus.getChildMeshes()) shadows.addShadowCaster(m);
  const doors = [-1, 1].map((s) => {
    const panel = new TransformNode('door', scene);
    panel.parent = bus;
    box(panel, 0, 1.52, -1.285, 0.57, 2.36, 0.035, blue);
    box(panel, 0, 1.6, -1.31, 0.47, 1.88, 0.02, glass);
    return (open) => {
      panel.position.x = s * (0.293 + 0.56 * open);
    };
  });
  return (state, t) => {
    car.setEnabled(t < 27);
    bus.setEnabled(t > 27);
    car.position.set(state.car, 0.01, 4.4);
    sedan.update(state.car, 0);
    brake.emissiveColor.set(state.brake ? 1 : 0.2, 0.01, 0);
    bus.position.set(state.bus, 0, 4.63);
    doors.forEach((update) => update(state.door));
  };
}
