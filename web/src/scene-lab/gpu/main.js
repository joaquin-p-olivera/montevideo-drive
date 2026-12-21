// Isolated still-frame experiment. Never imported by the game.
import {
  RenderPipeline,
  RenderTarget,
  DepthTexture,
  HalfFloatType,
  MeshStandardNodeMaterial,
  BufferAttribute,
} from 'three/webgpu';
import {
  texture,
  vec4,
  uniform,
  mix,
  uv,
  vec2,
  float,
  Fn,
  attribute,
  positionWorld,
  perspectiveDepthToViewZ,
} from 'three/tsl';
import { ssgi } from 'three/addons/tsl/display/SSGINode.js';
import { Ground } from '../../data.js';
import { roadSampler } from '../../wheel-contact.js';
import { solanoDetails, gradeVerge } from '../../solano.js';
import { flattenSetbacks } from '../../ground-repair.js';
import { createScene } from '../../viability/scene.js';

const status = document.querySelector('#status');
const split = document.querySelector('#split');
const line = document.querySelector('#line');

// The raw DTM includes part of the shop roof at pavement level. Apply the
// game's survey and grade repairs before baking the portable terrain mesh.
function survey({ scene, city }) {
  const ground = new Ground(city);
  ground.roadAt = roadSampler(city.arrays);
  const surveyed = solanoDetails(city, ground);
  flattenSetbacks(city, ground);
  gradeVerge(surveyed, ground);
  Object.assign(city.arrays, { height: ground.height, flags: ground.flags });
  // The base clay sample is multiplied by a finish-specific correction in
  // production GLSL. Here preserve the per-instance survey colours directly.
  for (const part of surveyed) {
    if (part.geometry?.attributes.finishData) {
      part.material.map = null;
      part.material.normalMap = null;
    }
  }
  scene.add(...surveyed);
  return ground;
}

// Same 1.70 m eye and target as the WebGL street view.
function rivera({ camera, scene }, ground) {
  // On the repaired shop frontage the DTM fills narrow pavement gaps.
  // Avoid projecting bright roof pixels from the orthophoto onto those gaps.
  const terrain = scene.getObjectByName('terrain');
  const pavement = scene.getObjectByName('sidewalk').material;
  const mask = Float32Array.from(ground.flags, (flag) => (flag & 4 ? 1 : 0));
  terrain.geometry.setAttribute('paved', new BufferAttribute(mask, 1));
  const material = new MeshStandardNodeMaterial();
  material.colorNode = mix(
    texture(terrain.material.map).rgb,
    texture(pavement.map, positionWorld.xz.mul(vec2(1, -1)).div(1.85)).rgb.mul(pavement.color),
    attribute('paved', 'float').smoothstep(0.05, 0.7)
  );
  material.aoMap = terrain.material.aoMap;
  terrain.material.dispose();
  terrain.material = material;

  const eye = (x, y) => [x, ground.heightAt(x, y) + 1.7, -y];
  camera.position.set(...eye(-118.095, 183.557));
  camera.lookAt(...eye(-104.757, 187.815));
  const sun = scene.children.find((o) => o.isDirectionalLight);
  sun.position.sub(sun.target.position);
  camera.getWorldDirection(sun.target.position).multiplyScalar(46).add(camera.position);
  sun.position.add(sun.target.position);
}

// Filter the two noisy SSGI fields together, before applying them to the
// sharp original. Linear depth rejects neighbours across silhouettes.
function bilateral(bounce, depth, camera, width, height) {
  const ao = bounce.getAONode();
  const gi = bounce.getGINode();
  const viewZ = (point) => perspectiveDepthToViewZ(depth.sample(point).r, camera.near, camera.far);
  return Fn(() => {
    const z = viewZ(uv()).toConst();
    const total = float(1).toVar();
    const lighting = vec4(gi.rgb, ao.r).toVar();
    for (const [dx, dy] of [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
      [-1, 1],
      [1, 1],
      [-1, -1],
      [1, -1],
    ]) {
      const point = uv().add(vec2(dx / width, dy / height));
      const distance = viewZ(point).sub(z).abs();
      const weight = distance.div(z.abs().mul(0.025).add(0.06)).saturate().oneMinus().toConst();
      total.addAssign(weight);
      lighting.addAssign(vec4(gi.sample(point).rgb, ao.sample(point).r).mul(weight));
    }
    return lighting.div(total);
  })();
}

async function compare() {
  const canvas = document.createElement('canvas');
  canvas.width = 1280;
  canvas.height = 720;
  let ground;
  const trial = await createScene({
    canvas,
    backend: 'webgpu',
    stage: 'D',
    prepare(context) {
      ground = survey(context);
    },
    onProgress: (f) => (status.textContent = f < 1 ? 'Cargando Buceo…' : 'Calculando la luz indirecta…'),
  });
  const { renderer, camera } = trial;
  const frame = new RenderTarget(canvas.width, canvas.height, {
    type: HalfFloatType,
    depthTexture: new DepthTexture(canvas.width, canvas.height),
  });
  const pipeline = new RenderPipeline(renderer);
  const color = texture(frame.texture);
  const depth = texture(frame.depthTexture);
  const bounce = ssgi(color, depth, null, camera);
  bounce.sliceCount.value = 4;
  bounce.stepCount.value = 9;
  bounce.useTemporalFiltering = false;
  bounce.useScreenSpaceSampling.value = false;
  bounce.radius.value = 5;
  bounce.thickness.value = 0.5;
  bounce.giIntensity.value = 2;
  const strength = uniform(0);

  try {
    // Freeze the linear, ungraded scene once. All three variants share the same
    // light, shadow map, geometry, traffic, depth and sRGB output transform.
    renderer.setRenderTarget(frame);
    rivera(trial, ground);
    renderer.render(trial.scene, camera);
    renderer.setRenderTarget(null);
    const filtered = bilateral(bounce, depth, camera, canvas.width, canvas.height);
    const occlusion = filtered.a.mul(0.78).add(0.22);
    const indirect = filtered.rgb.mul(strength.sub(1).max(0));
    const lit = color.rgb.mul(occlusion).add(indirect.mul(color.rgb.sqrt()));
    const shaded = depth.r.lessThan(1).select(lit, color.rgb);
    pipeline.outputNode = vec4(mix(color.rgb, shaded, strength.min(1)), 1);
    for (const [id, value] of [
      ['base', 0],
      ['ao', 1],
      ['result', 2],
    ]) {
      strength.value = value;
      pipeline.render();
      document.getElementById(id).getContext('2d').drawImage(canvas, 0, 0);
    }
    await renderer.backend.device.queue.onSubmittedWorkDone();
  } finally {
    renderer.setRenderTarget(null);
    pipeline.dispose();
    bounce.dispose();
    frame.dispose();
    await trial.dispose();
  }

  const toggle = document.querySelector('#toggle');
  toggle.onchange = () => {
    document.querySelector('#result').hidden = !toggle.checked;
    document.querySelector('#ao').hidden = toggle.checked;
  };
  toggle.disabled = false;
  split.oninput = () => {
    line.parentElement.style.setProperty('--split', split.value + '%');
    line.hidden = split.value === '0' || split.value === '100';
  };
  split.disabled = false;
  split.oninput();
  status.textContent = 'Mové el separador para comparar ambas versiones a 1280 × 720.';
  status.dataset.state = 'ready';
}

compare().catch((error) => {
  status.textContent = 'No se pudo completar el ensayo. ' + error.message;
  status.dataset.state = 'failed';
  console.error(error);
});
