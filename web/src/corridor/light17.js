import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { climates, coastalSky, exposure } from '../weather.js';
import { daylightBalance } from '../motion-look.js';
import { detailSun, followSun } from '../urban-light.js';
import { UltraUpdates } from '../ultra-updates.js';

// Fix the December sun at noon in Montevideo, independent of client time,
// so two recordings compare identical shadow lengths. The renderer uses
// east, altitude, -north coordinates.
function noon() {
  const phase = (12 - 13) / 7.2;
  const e = THREE.MathUtils.degToRad(78 * Math.cos((phase * Math.PI) / 2));
  const a = THREE.MathUtils.degToRad(-118 * phase);
  return new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e));
}

function makeSky(sunDir, climate) {
  const sky = new Sky();
  sky.userData.noAO = true;
  sky.scale.setScalar(4500);
  coastalSky(sky);
  const u = sky.material.uniforms;
  u.sunPosition.value.copy(sunDir);
  u.turbidity.value = 3;
  u.rayleigh.value = 1.5;
  u.mieCoefficient.value = 0.0035;
  u.mieDirectionalG.value = 0.8;
  u.cloudScale.value = 0.00046;
  u.cloudCoverage.value = climate.cloud;
  u.cloudDensity.value = climate.density;
  u.cloudSpeed.value = 0.0000015;
  return sky;
}

// Generate the HDR environment once, before the visible dome's polarizer.
// No loaded sector or player geometry is captured here.
function daylightMap(renderer, sky) {
  const capture = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  capture.add(sky);
  try {
    return pmrem.fromScene(capture);
  } finally {
    capture.remove(sky);
    pmrem.dispose();
  }
}

export async function light17({ scene, renderer, camera, origin, ground }) {
  // Both modules extend Three shader chunks. Keep the S16 control untouched
  // when it shares the same entry point but doesn't construct this lighting.
  const [{ attachFog, fogUniforms }] = await Promise.all([import('../fog.js'), import('../skylight.js')]);
  const climate = climates.clear,
    sunDir = noon();
  const { high } = daylightBalance(sunDir.y, 0, climate.sun);
  const baseExposure = (0.62 - 0.078) * (1 - 0.038 * high);
  const sky = makeSky(sunDir, climate);
  const env = daylightMap(renderer, sky);
  sky.material.fragmentShader = sky.material.fragmentShader.replace(
    'gl_FragColor = vec4( texColor, 1.0 );',
    `
    vec3 polarizer=mix(vec3(.58,.7,.88),vec3(.28,.51,.89),smoothstep(.02,.46,direction.y));
    polarizer*=mix(vec3(.77,.81,.9),vec3(.55,.66,.84),smoothstep(.015,.38,direction.y));
    gl_FragColor=vec4(texColor*polarizer,1.);`
  );
  sky.material.needsUpdate = true;
  scene.environment = env.texture;
  scene.environmentIntensity = 0.175;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = baseExposure;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  // Preserve Buceo's directional haze, with the far fade matched to S16's
  // short resident window rather than the extent of a fully loaded city.
  scene.fog = new THREE.Fog(0xa9b9c6, 60, 195);
  fogUniforms.uMarineHaze.value = 0.145 * climate.haze * (1 + 0.11 * high) * (1 + 0.19 * high);
  fogUniforms.uFogSunDir.value.copy(sunDir);
  fogUniforms.uFogSunColor.value.set(0xfff0dc);

  const hemi = new THREE.HemisphereLight(0xd8dde6, 0xb29e82, (0.49 + climate.fill) * (1 + 0.11 * high));
  const sun = new THREE.DirectionalLight(0xffffff, 4.2 * climate.sun);
  sun.castShadow = true;
  const shadow = sun.shadow;
  Object.assign(shadow.camera, { left: -170, right: 170, bottom: -170, top: 170, near: 1, far: 1400 });
  shadow.camera.updateProjectionMatrix();
  shadow.mapSize.setScalar(Math.min(renderer.capabilities.maxTextureSize, 4096));
  shadow.bias = -0.00005;
  shadow.normalBias = 0.028;
  shadow.radius = 1.85 + 0.38 * high;
  shadow.autoUpdate = false;
  scene.add(sky, hemi, sun, sun.target);
  // The cascade shader assumes this exact order of shadow-casting lights.
  const nearSun = detailSun(scene);
  nearSun.shadow.mapSize.setScalar(Math.min(renderer.capabilities.maxTextureSize, 2048));
  const right = new THREE.Vector3().crossVectors(sun.up, sunDir).normalize();
  const up = new THREE.Vector3().crossVectors(sunDir, right);
  const axes = [right, up];
  const atmosphere = { sky, hemi, sun, nearSun, climate, sunDir, night: 0, right, up, baseExposure };
  const updates = new UltraUpdates();
  const texel = (shadow.camera.right - shadow.camera.left) / shadow.mapSize.x;
  const lastEye = new THREE.Vector3();
  const surface = ground?.local(origin);
  // Missing sectors are solid for collisions. They must never register as
  // an infinitely tall occluder in the weather exposure probes.
  const roofs = {
    roofAt(x, y) {
      const height = surface.roofAt(x, y);
      return Number.isFinite(height) ? height : 0;
    },
  };
  let adaptation = 1;
  const attached = new WeakSet();
  function attach(group) {
    // Do not wrap a shared material again on every sector arrival.
    const fresh = [];
    function collect(m) {
      if (!m?.fog || attached.has(m)) return;
      attached.add(m);
      fresh.push(m);
    }
    group.traverse((node) => {
      if (Array.isArray(node.material)) node.material.forEach(collect);
      else collect(node.material);
    });
    if (fresh.length) attachFog({ traverse: (visit) => visit({ material: fresh }) });
  }
  attach(scene);

  function follow(position, dt = 0, pressure = false) {
    sky.position.copy(camera.position);
    sky.material.uniforms.time.value += dt;
    // Snap in the light image plane on slopes as well as flat streets.
    const target = sun.target.position;
    camera.getWorldDirection(target).multiplyScalar(60).add(camera.position);
    for (const axis of axes) {
      const dot = target.dot(axis);
      target.addScaledVector(axis, Math.round(dot / texel) * texel - dot);
    }
    sun.position.copy(target).addScaledVector(sunDir, 600);
    followSun(nearSun, atmosphere, camera.position);
    const cut = !updates.ready || camera.position.distanceToSquared(lastEye) > 36;
    if (surface) {
      adaptation = exposure(roofs, camera.position, sunDir, cut ? 10 : dt, adaptation);
      renderer.toneMappingExposure = baseExposure * adaptation;
    }
    lastEye.copy(camera.position);
    updates.update(camera, scene.environment, target, dt, pressure);
    shadow.needsUpdate = updates.far;
  }

  function dispose() {
    scene.remove(sky, hemi, sun, sun.target, nearSun, nearSun.target);
    scene.fog = null;
    if (scene.environment === env.texture) scene.environment = null;
    env.dispose();
    sky.material.dispose();
    sky.geometry.dispose();
    sun.dispose();
    nearSun.dispose();
  }
  return { ...atmosphere, follow, attach, dispose };
}
