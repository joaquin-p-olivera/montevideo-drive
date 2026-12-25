import { Engine } from '@babylonjs/core/Engines/engine';
import { Scene } from '@babylonjs/core/scene';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { Vector3, Matrix, Quaternion } from '@babylonjs/core/Maths/math.vector';
import { Color4 } from '@babylonjs/core/Maths/math.color';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { ImportMeshAsync } from '@babylonjs/core/Loading/sceneLoader';
import '@babylonjs/loaders/glTF/2.0';

// World coordinates are east, north, elevation. glTF uses east, up, south.
const gl = ([x, y, z]) => new Vector3(x, z, -y);
const engine = new Engine(document.querySelector('canvas'), true, { preserveDrawingBuffer: true });
const scene = new Scene(engine);
scene.useRightHandedSystem = true;
scene.clearColor = new Color4(0.57, 0.74, 0.92, 1);
const camera = new FreeCamera('survey', Vector3.Zero(), scene);
camera.minZ = 0.1;
camera.maxZ = 250;
new HemisphericLight('sky', Vector3.Up(), scene).intensity = 0.82;
new DirectionalLight('sun', new Vector3(0.5, -1, 0.25), scene).intensity = 0.75;

const variants = new Map();

window.loadPilot = async (layers) => {
  for (const { path, offset, variant } of layers) {
    const { meshes } = await ImportMeshAsync(path, scene);
    const roots = meshes.filter((mesh) => !mesh.parent);
    for (const root of roots) root.position.addInPlace(gl(offset));
    if (variant) {
      if (variants.has(variant)) throw new Error('Duplicate pilot variant');
      variants.set(variant, roots);
    }
  }
  return {
    meshes: scene.meshes.length,
    vertices: scene.meshes.reduce((sum, mesh) => sum + mesh.getTotalVertices(), 0),
  };
};
window.capturePose = async ({ position, rotation, fov, enabled = [] }) => {
  const active = new Set(enabled);
  for (const name of active) if (!variants.has(name)) throw new Error('Missing pilot variant');
  for (const [name, roots] of variants) {
    for (const root of roots) root.setEnabled(active.has(name));
  }
  const [right, down, forward] = rotation.map(gl);
  const basis = Matrix.Identity();
  Matrix.FromXYZAxesToRef(right, down.negate(), forward.negate(), basis);
  camera.rotationQuaternion = Quaternion.FromRotationMatrix(basis);
  camera.position.copyFrom(gl(position));
  camera.fov = fov;
  await scene.whenReadyAsync();
  scene.render();
  const view = camera.getViewMatrix(true);
  for (const [axis, expected] of [
    [right, Vector3.Right()],
    [down, Vector3.Down()],
    [forward, new Vector3(0, 0, -1)],
  ]) {
    if (Vector3.Distance(Vector3.TransformNormal(axis, view), expected) > 0.0001)
      throw new Error('Camera basis mismatch');
  }
  return scene.getActiveMeshes().length;
};
