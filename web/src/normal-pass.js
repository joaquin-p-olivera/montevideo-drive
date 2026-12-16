import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';

// This pass must immediately follow the main RenderPass. The same camera
// and scene have just been updated, including moving cars and pedestrians.
// Keep the next frame and reflection cameras on their ordinary update path.
export class SceneGTAOPass extends GTAOPass {
  constructor(...args) {
    super(...args);
    const material = this.gtaoMaterial;
    if (material.defines.SAMPLES !== 32) return;

    // Three r187 Ultra uses five directions, seven pairs per direction.
    // Fade out the three outermost pairs in order, keeping the original
    // sample locations. Reuse one program and the full live G-buffer.
    const shader = material.fragmentShader;
    const loop = 'for (int j = 0; j < STEPS; ++j) {';
    const x = 'cosHorizons.x += max', y = 'cosHorizons.y += max';
    if (![loop, x, y].every(token => shader.includes(token))) return;
    material.uniforms.uHorizonPressure = {value: 0};
    material.fragmentShader = 'uniform float uHorizonPressure;\n' + shader
      .replace(loop, `
        float pairs = float(STEPS) - 3.0 * uHorizonPressure * smoothstep(18.0, 60.0, -viewPos.z);
        for (int j = 0; j < int(ceil(pairs)); ++j) {
          float weight = min(1.0, pairs - float(j));`)
      .replace(x, 'cosHorizons.x += weight * max')
      .replace(y, 'cosHorizons.y += weight * max');

    // In Ultra the Poisson filter samples three turns of eight points.
    // Fade out only the outer turn beyond the close view. Each skipped
    // point saves one AO, one depth and one normal lookup. Scale both
    // the contribution and its normalization to keep flat surfaces flat.
    const filter = this.pdMaterial;
    const taps = 'for (int i = 0; i < SAMPLES; i++) {';
    const apply = 'denoiseSample(center, viewNormal, viewPos, sampleUv, denoised, totalWeight);';
    if (this.pdSamples !== 24 || this.pdRings !== 3 ||
        ![taps, apply].every(token => filter.fragmentShader.includes(token))) return;
    filter.uniforms.uHorizonPressure = material.uniforms.uHorizonPressure;
    filter.fragmentShader = 'uniform float uHorizonPressure;\n' + filter.fragmentShader
      .replace(taps, `
        float outer = 1.0 - uHorizonPressure * smoothstep(18.0, 42.0, -viewPos.z);
        ${taps}
          if (i >= 16 && outer <= 0.0) break;`)
      .replace(apply, `
          vec3 sum = vec3(0.0);
          float weight = 0.0;
          denoiseSample(center, viewNormal, viewPos, sampleUv, sum, weight);
          float fade = i < 16 ? 1.0 : outer;
          denoised += fade * sum;
          totalWeight += fade * weight;`);
  }

  setPressure(active, dt, instant=false) {
    const amount = this.gtaoMaterial.uniforms.uHorizonPressure;
    if (!amount) return;
    const step = Math.min(dt, .05);
    amount.value = instant ? (active ? 1 : 0) :
      Math.max(0, Math.min(1, amount.value + (active ? step : -step)));
  }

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
