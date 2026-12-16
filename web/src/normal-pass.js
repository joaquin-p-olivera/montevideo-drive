import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';

// This pass must immediately follow the main RenderPass. The same camera
// and scene have just been updated, including moving cars and pedestrians.
// Keep the next frame and reflection cameras on their ordinary update path.
export class SceneGTAOPass extends GTAOPass {
  #hidden = [];
  #exclude = object => {
    // Transparent cards and contact patches would become solid occluders.
    if (object.userData.noAO) {
      this.#hidden.push(object);
      object.visible = false;
    }
  };

  render(renderer, writeBuffer, readBuffer, deltaTime, maskActive) {
    const {scene, camera} = this;
    const autoScene = scene.matrixWorldAutoUpdate;
    const autoCamera = camera.matrixWorldAutoUpdate;
    const shadows = renderer.shadowMap.autoUpdate;
    const material = scene.overrideMaterial;
    try {
      scene.traverseVisible(this.#exclude);
      scene.matrixWorldAutoUpdate = camera.matrixWorldAutoUpdate = false;
      renderer.shadowMap.autoUpdate = false;
      super.render(renderer, writeBuffer, readBuffer, deltaTime, maskActive);
    } finally {
      scene.overrideMaterial = material;
      renderer.shadowMap.autoUpdate = shadows;
      camera.matrixWorldAutoUpdate = autoCamera;
      scene.matrixWorldAutoUpdate = autoScene;
      for (const object of this.#hidden) object.visible = true;
      this.#hidden.length = 0;
    }
  }
}
