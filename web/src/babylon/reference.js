import * as T from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { SSRPass } from 'three/addons/postprocessing/SSRPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { probe, sun, surface, casts, reflectors } from './look.js';

// Controlled WebGL reference, deliberately separate from the game's Ultra
// compositor. In both engines keep all passes present and vary SSR gain.
export async function three(canvas, { groups }, ssr) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true });
  renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(49, canvas.width / canvas.height, 0.14, 380);
  scene.fog = new T.FogExp2(new T.Color(0.66, 0.78, 0.9), 0.004);
  scene.environment = await new HDRLoader().loadAsync(probe);
  scene.environment.mapping = T.EquirectangularReflectionMapping;
  scene.environmentIntensity = 0.68;
  scene.environmentRotation.y = Math.PI;
  const light = new T.DirectionalLight(new T.Color(1, 0.93, 0.83), 3.6);
  light.position.fromArray(sun).normalize().multiplyScalar(105);
  light.castShadow = true;
  light.shadow.mapSize.set(2048, 2048);
  Object.assign(light.shadow.camera, { left: -30, right: 30, bottom: -30, top: 30, near: 1, far: 210 });
  light.shadow.camera.updateProjectionMatrix();
  light.shadow.bias = -0.00013;
  light.shadow.normalBias = 0.014;
  scene.add(light, light.target);
  const cache = new Map(),
    loader = new T.TextureLoader();
  function texture(src, normal = false) {
    if (!cache.has(src))
      cache.set(
        src,
        (async () => {
          const tex = typeof src === 'string' ? await loader.loadAsync(src) : new T.CanvasTexture(src);
          if (!normal) tex.colorSpace = T.SRGBColorSpace;
          tex.wrapS = tex.wrapT = T.RepeatWrapping;
          tex.anisotropy = 8;
          return tex;
        })()
      );
    return cache.get(src);
  }
  const roads = [],
    selects = [];
  const meshes = await Promise.all(
    groups.map(async (g) => {
      const s = surface(g);
      const geometry = new T.BufferGeometry();
      for (const [key, values, size] of [
        ['position', g.positions, 3],
        ['normal', g.normals, 3],
        ['color', g.colors, 4],
        ['uv', g.uv, 2],
      ])
        geometry.setAttribute(key, new T.BufferAttribute(values, size));
      geometry.setIndex(new T.BufferAttribute(g.indices, 1));
      const base = {
        vertexColors: true,
        side: T.DoubleSide,
        color: new T.Color(...s.tint),
        map: s.map ? await texture(s.map) : null,
      };
      if (g.kind === 'contact')
        return new T.Mesh(
          geometry,
          new T.MeshBasicMaterial({ ...base, transparent: true, depthWrite: false })
        );
      if (g.kind.startsWith('atlas'))
        Object.assign(base, { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
      if (g.kind === 'sky') return new T.Mesh(geometry, new T.MeshBasicMaterial({ ...base, fog: false }));
      const mat = new T.MeshPhysicalMaterial({
        ...base,
        roughness: s.roughness,
        metalness: s.metallic,
        clearcoat: s.coat ? 1 : 0,
        clearcoatRoughness: 0.1,
        alphaTest: s.alpha ? 0.36 : 0,
      });
      if (s.normal) {
        mat.normalMap = await texture(s.normal, true);
        mat.normalScale.setScalar(s.street ? 0.19 : 0.48);
      }
      const mesh = new T.Mesh(geometry, mat);
      mesh.castShadow = casts(s);
      mesh.receiveShadow = true;
      if (s.street) roads.push({ mat, s });
      if (reflectors(s)) selects.push(mesh);
      return mesh;
    })
  );
  scene.add(...meshes);
  const composer = new EffectComposer(renderer);
  const pass = new SSRPass({ renderer, scene, camera, width: canvas.width, height: canvas.height, selects });
  pass.maxDistance = 65;
  pass.thickness = 0.26;
  pass.fresnel = true;
  pass.opacity = ssr ? 0.75 : 0;
  const aa = new ShaderPass(FXAAShader);
  aa.uniforms.resolution.value.set(1 / canvas.width, 1 / canvas.height);
  composer.addPass(pass);
  composer.addPass(new OutputPass());
  composer.addPass(aa);
  renderer.info.autoReset = false;
  const draw = () => {
    renderer.info.reset();
    composer.render();
  };
  return {
    name: 'Three.js · WebGL 2',
    draw,
    calls: () => renderer.info.render.calls,
    stats: () => ({ webgpu: false, ssr: pass.opacity > 0, width: canvas.width, height: canvas.height }),
    setPose({ eye, aim, fov }) {
      camera.position.fromArray(eye);
      camera.lookAt(...aim);
      camera.fov = T.MathUtils.radToDeg(fov);
      camera.updateProjectionMatrix();
    },
    ssr: (on) => {
      pass.opacity = on ? 0.75 : 0;
    },
    wet(on) {
      for (const { mat, s } of roads) {
        mat.roughness = on ? s.roughness : 0.89;
        mat.metalness = on ? s.metallic : 0.01;
        mat.normalScale.setScalar(on ? 0.19 : 0.62);
      }
      pass.selects = on ? selects : selects.filter((m) => !roads.some((r) => r.mat === m.material));
    },
    resize() {
      renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
      camera.aspect = canvas.width / canvas.height;
      camera.updateProjectionMatrix();
      composer.setSize(canvas.width, canvas.height);
      aa.uniforms.resolution.value.set(1 / canvas.width, 1 / canvas.height);
    },
    async present() {
      draw();
    },
  };
}
