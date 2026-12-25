import {
  Engine,
  Scene,
  FreeCamera,
  Vector3,
  Color4,
  HemisphericLight,
  DirectionalLight,
  AppendSceneAsync,
} from '@babylonjs/core';
import '@babylonjs/loaders/glTF';

const engine = new Engine(globalThis.document.querySelector('canvas'), true, {
  preserveDrawingBuffer: true,
});
engine.displayLoadingUI = () => {};
globalThis.capture = async (file, distance, angle, display = false) => {
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  scene.clearColor = new Color4(0.76, 0.78, 0.78, 1);
  const dir = new DirectionalLight('sun', new Vector3(-0.6, -0.88, -1), scene);
  dir.intensity = 2.15;
  const sky = new HemisphericLight('sky', new Vector3(0, 1, 0.55), scene);
  sky.intensity = 1.25;
  sky.groundColor.set(0.48, 0.41, 0.34);
  await AppendSceneAsync('/' + file, scene);
  const side = file.startsWith('books') ? 1 : -1;
  const detail = distance === 3 && angle !== 0;
  const targetX = display ? 0.62 : detail ? side * (scene.getWorldExtends().max.x - 0.83) : 0;
  const rad = ((detail ? -side : 1) * angle * Math.PI) / 180;
  const camera = new FreeCamera(
    'eye',
    new Vector3(targetX + distance * Math.sin(rad), 1.65, distance * Math.cos(rad)),
    scene
  );
  camera.setTarget(new Vector3(targetX, 1.65, 0));
  camera.minZ = 0.05;
  camera.fov = 1.28;
  await scene.whenReadyAsync();
  const frame = () => {
    engine.beginFrame();
    scene.render();
    engine.endFrame();
  };
  frame();
  engine._drawCalls.fetchNewFrame();
  frame();
  const stats = {
    triangles: scene.getActiveIndices() / 3,
    draws: engine._drawCalls.current,
    materials: new Set(scene.meshes.filter((m) => m.getTotalIndices()).map((m) => m.material)).size,
    renderer: engine.getGlInfo().renderer,
  };
  scene.dispose();
  return stats;
};
