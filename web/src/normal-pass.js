import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';

// Denoising already computes view-space Z. Store it in the spare alpha of
// the half-float target so the four AO taps carry their own depth, even on
// thin geometry. Sky pixels were cleared to white and have positive alpha.
// Reconstruct in the existing full-size blend, with no extra scene pass.
const guidedBlend = /* glsl */ `
  uniform sampler2D tDiffuse, tNormal;
  uniform highp sampler2D tDepth;
  uniform mat4 cameraProjectionMatrixInverse;
  uniform float intensity;
  varying vec2 vUv;

  void main() {
    float depth = texture2D(tDepth, vUv).r;
    gl_FragColor = vec4(1.);
    if (depth >= 1.) return;
    vec4 view = cameraProjectionMatrixInverse * vec4(vec3(vUv, depth) * 2. - 1., 1.);
    vec3 p = view.xyz / view.w;
    vec3 n = texture2D(tNormal, vUv).xyz * 2. - 1.;
    ivec2 size = textureSize(tDiffuse, 0);
    vec2 fullSize = vec2(textureSize(tDepth, 0));
    vec2 coord = (vUv * fullSize - .5) * .5;
    vec2 f = fract(coord);
    float weight = 0., occlusion = 0.;
    for (int i = 0; i < 4; i++) {
      ivec2 d = ivec2(i % 2, i / 2);
      ivec2 q = clamp(ivec2(floor(coord)) + d, ivec2(0), size - 1);
      vec4 tap = texelFetch(tDiffuse, q, 0);
      if (tap.a >= 0.) continue;

      // Accept sloped roads using distance to the centre tangent plane.
      // Also reject large depth jumps on grazing silhouettes.
      vec2 uv = (vec2(q) * 2. + .5) / fullSize;
      vec3 ray = (cameraProjectionMatrixInverse * vec4(uv * 2. - 1., 1., 1.)).xyz;
      vec3 delta = ray * (tap.a / ray.z) - p;
      float tolerance = .025 + .002 * abs(p.z);
      float plane = abs(dot(delta, n)) / tolerance;
      float edge = abs(delta.z) / (.12 + .08 * abs(p.z));
      vec2 linear = mix(1. - f, f, vec2(d));
      float w = linear.x * linear.y * (1. - smoothstep(.5, 2., max(plane, edge)));
      weight += w;
      occlusion += w * (1. - tap.r);
    }
    // Leave unmatched subpixel features unshadowed instead of bleeding
    // occlusion onto a different surface. Preserve the scene alpha.
    gl_FragColor = vec4(vec3(1. - intensity * occlusion / max(weight, .05)), 1.);
  }
`;

// This pass must immediately follow the main RenderPass. The same camera
// and scene have just been updated, including moving cars and pedestrians.
// Keep the next frame and reflection cameras on their ordinary update path.
export class SceneGTAOPass extends GTAOPass {
  constructor(...args) {
    super(...args);
    const material = this.gtaoMaterial;
    if (material.defines.SAMPLES !== 32) return;

    const params = new URLSearchParams(globalThis.location?.search);
    const internal = this.camera.isPerspectiveCamera && !!this.normalRenderTarget;
    this.halfResolution = internal && params.get('aoHalf') === '1';
    if (this.halfResolution) {
      // A half-sized pixel centre otherwise falls exactly between four
      // nearest-filter depth texels at even sizes. Use one stable sample
      // for the normal, depth and view ray, including after a resize.
      for (const pass of [material, this.pdMaterial]) {
        pass.fragmentShader = pass.fragmentShader
          .replace(
            'float depth = getDepth(vUv.xy);',
            `
            vec2 centerUv = (gl_FragCoord.xy * 2. - .5) / vec2(textureSize(tDepth, 0));
            float depth = getDepth(centerUv);`
          )
          .replace('getViewNormal(vUv)', 'getViewNormal(centerUv)')
          .replace('getViewPosition(vUv, depth)', 'getViewPosition(centerUv, depth)');
      }
      this.pdMaterial.defines.FRAGMENT_OUTPUT = 'vec4(denoised, viewPos.z)';
      this.pdMaterial.uniforms.radius.value *= 0.5;
      const blend = this.blendMaterial;
      blend.fragmentShader = guidedBlend;
      for (const key of ['tDepth', 'tNormal', 'cameraProjectionMatrixInverse']) {
        blend.uniforms[key] = this.pdMaterial.uniforms[key];
      }
      this.setSize(this.width, this.height);
    }

    // Three r187 Ultra uses five directions, seven pairs per direction.
    // Retain at least four pairs per direction as distant taps fade out.
    const shader = material.fragmentShader;
    const loop = 'for (int j = 0; j < STEPS; ++j) {';
    const x = 'cosHorizons.x += max',
      y = 'cosHorizons.y += max';
    if (![loop, x, y].every((token) => shader.includes(token))) return;
    // Alternative to half-resolution AO for thin silhouettes. Changing
    // SAMPLES would shift every contact sample. Instead fade just the last
    // pair between 6 and 18 m, keeping all five directions. Redistribute
    // 16 denoise taps over the same radius in two complete rings.
    this.aoBudget =
      internal &&
      !this.halfResolution &&
      params.get('aoBudget') === '1' &&
      this.pdSamples === 24 &&
      this.pdRings === 3;
    if (this.aoBudget) this.updatePdMaterial({ samples: 16, rings: 2 });
    const pressure = 'uHorizonPressure * smoothstep(18.0, 60.0, -viewPos.z)';
    const pairs = this.aoBudget
      ? `float(STEPS) - smoothstep(6.0, 18.0, -viewPos.z) - 2.0 * ${pressure}`
      : `float(STEPS) - 3.0 * ${pressure}`;
    material.uniforms.uHorizonPressure = { value: 0 };
    material.fragmentShader =
      'uniform float uHorizonPressure;\n' +
      shader
        .replace(
          loop,
          `
        float pairs = ${pairs};
        for (int j = 0; j < int(ceil(pairs)); ++j) {
          float weight = min(1.0, pairs - float(j));`
        )
        .replace(x, 'cosHorizons.x += weight * max')
        .replace(y, 'cosHorizons.y += weight * max');

    // In Ultra the Poisson filter samples three turns of eight points.
    // Fade out only the outer turn beyond the close view. Each skipped
    // point saves one AO, one depth and one normal lookup. Scale both
    // the contribution and its normalization to keep flat surfaces flat.
    const filter = this.pdMaterial;
    const taps = 'for (int i = 0; i < SAMPLES; i++) {';
    const apply = 'denoiseSample(center, viewNormal, viewPos, sampleUv, denoised, totalWeight);';
    if (
      this.pdSamples !== 24 ||
      this.pdRings !== 3 ||
      ![taps, apply].every((token) => filter.fragmentShader.includes(token))
    )
      return;
    filter.uniforms.uHorizonPressure = material.uniforms.uHorizonPressure;
    filter.fragmentShader =
      'uniform float uHorizonPressure;\n' +
      filter.fragmentShader
        .replace(
          taps,
          `
        float outer = 1.0 - uHorizonPressure * smoothstep(18.0, 42.0, -viewPos.z);
        ${taps}
          if (i >= 16 && outer <= 0.0) break;`
        )
        .replace(
          apply,
          `
          vec3 sum = vec3(0.0);
          float weight = 0.0;
          denoiseSample(center, viewNormal, viewPos, sampleUv, sum, weight);
          float fade = i < 16 ? 1.0 : outer;
          denoised += fade * sum;
          totalWeight += fade * weight;`
        );
  }

  setSize(width, height) {
    if (!this.halfResolution) return super.setSize(width, height);
    // Composer sizes can be fractional under dynamic resolution. Match the
    // allocated G-buffer and keep the final row/column for odd sizes.
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    this.normalRenderTarget.setSize(this.width, this.height);
    const w = Math.ceil(this.width / 2),
      h = Math.ceil(this.height / 2);
    this.gtaoRenderTarget.setSize(w, h);
    this.pdRenderTarget.setSize(w, h);
    this.gtaoMaterial.uniforms.resolution.value.set(w, h);
    this.pdMaterial.uniforms.resolution.value.set(w, h);
    // GTAOPass.render refreshes both projection matrices before every draw.
  }

  setPressure(active, dt, instant = false) {
    const amount = this.gtaoMaterial.uniforms.uHorizonPressure;
    if (!amount) return;
    const step = Math.min(dt, 0.05);
    amount.value = instant
      ? active
        ? 1
        : 0
      : Math.max(0, Math.min(1, amount.value + (active ? step : -step)));
  }

  #hidden = [];
  #exclude = (object) => {
    // Transparent cards and contact patches would become solid occluders.
    if (object.userData.noAO) {
      this.#hidden.push(object);
      object.visible = false;
    }
  };

  render(renderer, writeBuffer, readBuffer, deltaTime, maskActive) {
    const { scene, camera } = this;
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
