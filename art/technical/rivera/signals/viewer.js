import {
  Engine,
  Scene,
  FreeCamera,
  Vector3,
  Color3,
  Color4,
  Matrix,
  DirectionalLight,
  HemisphericLight,
  ImportMeshAsync,
} from '@babylonjs/core';

import '@babylonjs/loaders/glTF';

const canvas = globalThis.document.querySelector('canvas');
const engine = new Engine(canvas, true, { preserveDrawingBuffer: true });
engine.displayLoadingUI = () => {};
globalThis.renderer = engine.getGlInfo().renderer;
const scene = new Scene(engine);
scene.useRightHandedSystem = true;
const eye = new FreeCamera('driver', new Vector3(0, 1.55, 3), scene);
eye.minZ = 0.05;
const sun = new DirectionalLight('sun', new Vector3(-0.55, -0.72, -1), scene);
const sky = new HemisphericLight('sky', new Vector3(0, 1, 0.45), scene);
sky.groundColor.set(0.42, 0.38, 0.31);
const models = new Map();
const colors = {
  Red: [1, 0.12, 0.08],
  Yellow: [1, 0.7, 0.05],
  Green: Color3.FromHexString('#00ff62').toLinearSpace().asArray(),
};
const inactive = Color3.FromHexString('#141918').toLinearSpace();
const target = new Vector3(0, 3.05, 0.375);
const readback = globalThis.document.createElement('canvas');
readback.width = 1920;
readback.height = 1080;
const context = readback.getContext('2d', { willReadFrequently: true });

function frame() {
  engine.beginFrame();
  scene.render();
  engine.endFrame();
}
globalThis.loadSignals = async () => {
  for (let variant = 0; variant < 3; variant++)
    for (let lod = 0; lod < 3; lod++) {
      const { meshes } = await ImportMeshAsync('/signal-' + variant + '-' + lod + '.glb', scene);
      const parts = meshes.filter((m) => m.getTotalIndices());
      for (const part of parts) part.setEnabled(false);
      models.set(variant + '-' + lod, parts);
    }
};
globalThis.expose = async ({ variant, lod, distance, phase, shade, angle = 0, detail = false }) => {
  for (const parts of models.values()) for (const part of parts) part.setEnabled(false);
  const parts = models.get(variant + '-' + lod);
  for (const part of parts) {
    part.setEnabled(true);
    const mat = part.material;
    if (mat.name in colors)
      mat.albedoColor.copyFrom(mat.name === phase ? Color3.FromArray(colors[phase]) : inactive);
  }
  const rad = (angle * Math.PI) / 180;
  eye.position.set(distance * Math.sin(rad), detail ? 3.05 : 1.55, 0.375 + distance * Math.cos(rad));
  eye.setTarget(target);
  eye.fov = detail ? 0.39 : 0.8;
  sun.intensity = shade ? 0 : 2.65;
  sky.intensity = shade ? 0.52 : 1.06;
  scene.clearColor = shade ? new Color4(0.43, 0.49, 0.52, 1) : new Color4(0.69, 0.8, 0.86, 1);
  await scene.whenReadyAsync();
  frame();
  engine._drawCalls.fetchNewFrame();
  frame();
  context.drawImage(canvas, 0, 0);
  const viewport = eye.viewport.toGlobal(canvas.width, canvas.height);
  const samples = [3.35, 3.05, 2.75].map((y) => {
    const p = Vector3.Project(
      new Vector3(0, y, 0.375),
      Matrix.Identity(),
      scene.getTransformMatrix(),
      viewport
    );
    const rgba = context.getImageData(Math.floor(p.x) - 1, Math.floor(p.y) - 1, 3, 3).data;
    return [0, 1, 2].map((c) => {
      let total = 0;
      for (let i = c; i < rgba.length; i += 4) total += rgba[i];
      return Math.round(total / 9);
    });
  });
  return {
    samples,
    draws: engine._drawCalls.current,
    triangles: scene.getActiveIndices() / 3,
    materials: new Set(parts.map((p) => p.material)).size,
  };
};

// Native-pixel crops, before JPEG encoding. The optical centre is always on axis.
const plate = globalThis.document.createElement('canvas');
plate.width = 1216;
plate.height = 816;
const ctx = plate.getContext('2d');
ctx.fillStyle = '#16262e';
ctx.fillRect(0, 0, plate.width, plate.height);
ctx.font = 'bold 19px sans-serif';
ctx.fillStyle = '#edf2ed';
ctx.textAlign = 'center';
ctx.fillText('SOL', 364, 36);
ctx.fillText('SOMBRA', 926, 36);
globalThis.addCell = (lod, shade, phase) => {
  const y = [59, 513, 697][lod];
  const height = [440, 170, 104][lod];
  const x = 94 + Object.keys(colors).indexOf(phase) * 182 + (shade ? 562 : 0);
  ctx.drawImage(canvas, 871, 540 - height / 2, 178, height, x, y, 178, height);
  ctx.fillText([3, 15, 40][lod] + ' m', 45, y + height / 2);
};
globalThis.plateImage = () => plate.toDataURL('image/png');
