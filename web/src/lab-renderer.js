// Sector experiments share the production coordinate system. Keep the
// streamed CPU buffers independent from the lifetime of Babylon resources.
import {
  Engine,
  WebGPUEngine,
  Scene,
  FreeCamera,
  Vector3,
  Color3,
  Color4,
  Matrix,
  Quaternion,
  DirectionalLight,
  HemisphericLight,
  Mesh,
  VertexData,
  PBRMaterial,
  Texture,
  RawTexture,
  ShadowGenerator,
  DefaultRenderingPipeline,
  ReflectionProbe,
  SSAO2RenderingPipeline,
  SpotLight,
  Constants,
  SSRRenderingPipeline,
} from '@babylonjs/core';
import { Beam } from './geometry/index.js';
const color = (c) => new Color3(c.r, c.g, c.b);
export async function labRenderer({ canvas, backend = 'webgl', antialias, preserveDrawingBuffer }) {
  const gpu = backend === 'webgpu';
  const engine = gpu
    ? new WebGPUEngine(canvas, { antialias })
    : new Engine(canvas, antialias, { preserveDrawingBuffer });
  if (gpu) await engine.initAsync();
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  const camera = new FreeCamera('observer', Vector3.Zero(), scene);
  const sun = new DirectionalLight('solar', new Vector3(-0.38, -0.82, 0.42).normalize(), scene);
  sun.intensity = 2;
  const sky = new HemisphericLight('sky', Vector3.Up(), scene);
  sky.groundColor = new Color3(0.63, 0.57, 0.5);
  sky.intensity = 1.25;
  const revisions = new WeakMap();
  const meshes = new Map(),
    materials = new Map(),
    textures = new Map();
  let shadows,
    probe,
    ratio = 1,
    w,
    h;
  const info = {
    render: {},
    memory: {},
    reset() {
      engine._drawCalls.fetchNewFrame();
    },
  };
  function texture(t) {
    if (!t) return null;
    if (textures.has(t)) return textures.get(t);
    const im = t.image;
    const tex = im.data
      ? new RawTexture(
          im.data,
          im.width,
          im.height,
          t.format === 'r' ? Constants.TEXTUREFORMAT_R : Constants.TEXTUREFORMAT_RGBA,
          scene,
          true,
          false
        )
      : new Texture(im.src || im.toDataURL(), scene);
    tex.uScale = t.repeat.x;
    tex.vScale = t.repeat.y;
    tex.gammaSpace = t.colorSpace === 'srgb';
    tex.anisotropicFilteringLevel = t.anisotropy ?? 4;
    textures.set(t, tex);
    return tex;
  }
  function finish(m) {
    if (materials.has(m)) return materials.get(m);
    const mat = new PBRMaterial(m.name || 'finish', scene);
    mat.albedoColor = color(m.color);
    mat.directIntensity = 1.25;
    mat.albedoTexture = texture(m.map);
    mat.bumpTexture = texture(m.normalMap);
    mat.ambientTexture = texture(m.aoMap);
    if (mat.ambientTexture) mat.ambientTexture.coordinatesIndex = 1;
    mat.metallic = m.metalness;
    mat.roughness = m.roughness;
    if (m.transparent) {
      mat.alpha = m.opacity;
      mat.disableDepthWrite = m.depthWrite === false;
    }
    mat.backFaceCulling = false;
    mat.twoSidedLighting = true;
    if (m.alphaTest) {
      mat.useAlphaFromAlbedoTexture = true;
      mat.alphaCutOff = m.alphaTest;
      mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHATEST;
      if (mat.albedoTexture) mat.albedoTexture.hasAlpha = true;
    }
    if (m.polygonOffset) mat.zOffset = m.polygonOffsetFactor;
    if (probe && (m.reflectivity || m.metalness > 0.2)) {
      mat.reflectionTexture = probe.cubeTexture;
      mat.roughness = Math.min(0.32, mat.roughness);
    }
    materials.set(m, mat);
    return mat;
  }
  function upload(o) {
    const mesh = new Mesh(o.name || 'sector', scene);
    const data = new VertexData(),
      g = o.geometry,
      a = g.attributes;
    data.positions = a.position.array;
    data.indices = g.index?.array ?? Uint32Array.from({ length: a.position.count }, (_, i) => i);
    data.normals = a.normal?.array ?? new Float32Array(data.positions.length);
    if (!a.normal)
      VertexData.ComputeNormals(data.positions, data.indices, data.normals, { useRightHandedSystem: true });
    if (a.uv) data.uvs = a.uv.array;
    if (a.house || a.aInfo) {
      data.uvs = new Float32Array(a.position.count * 2);
      for (let i = 0; i < a.position.count; i++) {
        const base = a.house ? a.house.getX(i) : (a.aInfo.getX(i) - 16384) * 0.01;
        const height = a.aInfo ? a.aInfo.getY(i) * 0.01 : 3;
        const pitch = height / Math.max(1, Math.round(height / 3));
        const x = a.position.getX(i),
          z = a.position.getZ(i);
        data.uvs[2 * i] = (x * a.normal.getZ(i) - z * a.normal.getX(i)) / 3.4;
        data.uvs[2 * i + 1] = (a.position.getY(i) - base) / Math.max(2.6, pitch);
        if (Math.abs(a.normal.getY(i)) > 0.55) data.uvs[2 * i + 1] = 0.03;
      }
    }
    if (a.uv1) data.uvs2 = a.uv1.array;
    if (a.color) data.colors = a.color.array;
    data.applyToMesh(mesh);
    // Only the active cross-boundary dependencies are present in the draw range.
    if (g.index && Number.isFinite(g.drawRange.count)) {
      const { start, count } = g.drawRange;
      mesh.setIndices(g.index.array.subarray(start, start + count));
      revisions.set(mesh, g.index.version);
    }

    mesh.receiveShadows = !!o.receiveShadow;
    mesh.rotationQuaternion = Quaternion.Identity();
    if (o.castShadow) shadows?.addShadowCaster(mesh);
    if (probe && !o.isInstancedMesh) probe.renderList.push(mesh);
    return mesh;
  }
  function sync(root) {
    root.updateMatrixWorld();
    const used = new Set(),
      surfaces = new Set(),
      images = new Set();
    function visit(o, parentVisible = true) {
      const visible = parentVisible && o.visible;
      // Hidden sector sources back the collision index, not a second set of draw calls.
      if (!visible && !meshes.has(o)) return;

      if (o.isMesh || o instanceof Beam) {
        if (!meshes.has(o)) {
          meshes.set(
            o,
            o instanceof Beam
              ? new SpotLight('vehicle', Vector3.Zero(), Vector3.Right(), 2 * o.angle, 3, scene)
              : upload(o)
          );
        }
        const mesh = meshes.get(o);
        used.add(o);
        mesh.setEnabled(visible && (!o.isInstancedMesh || o.count > 0));
        if (o instanceof Beam) {
          mesh.position.copyFromFloats(...o.position.clone().setFromMatrixPosition(o.matrixWorld));
          mesh.setDirectionToTarget(
            new Vector3(...o.position.clone().setFromMatrixPosition(o.target.matrixWorld))
          );
          mesh.intensity = o.intensity;
          mesh.range = o.distance;
          return;
        }
        const g = o.geometry;
        if (g.index && Number.isFinite(g.drawRange.count) && revisions.get(mesh) !== g.index.version) {
          const { start, count } = g.drawRange;
          mesh.setIndices(g.index.array.subarray(start, start + count));
          revisions.set(mesh, g.index.version);
        }
        const m = Array.isArray(o.material) ? o.material[0] : o.material;
        surfaces.add(m);
        for (const t of [m.map, m.normalMap, m.aoMap]) if (t) images.add(t);
        mesh.material = finish(m);
        mesh.material.emissiveColor = color(m.emissive).scale(m.emissiveIntensity);
        Matrix.FromArray(o.matrixWorld.elements).decompose(
          mesh.scaling,
          mesh.rotationQuaternion,
          mesh.position
        );
        if (o.isInstancedMesh && o.count) {
          if (mesh.metadata !== o.instanceMatrix.array) {
            mesh.thinInstanceSetBuffer('matrix', o.instanceMatrix.array, 16, false);
            if (o.instanceColor) mesh.thinInstanceSetBuffer('color', o.instanceColor.array, 3, false);
            mesh.metadata = o.instanceMatrix.array;
          } else {
            mesh.thinInstanceBufferUpdated('matrix');
            if (o.instanceColor) mesh.thinInstanceBufferUpdated('color');
          }
          mesh.thinInstanceCount = o.count;
          mesh.thinInstanceRefreshBoundingInfo();
        }
      }
      for (const c of o.children) visit(c, visible);
    }
    visit(root);
    for (const [map, keep] of [
      [meshes, used],
      [materials, surfaces],
      [textures, images],
    ])
      for (const [key, obj] of map)
        if (!keep.has(key)) {
          if (probe && map === meshes) {
            const i = probe.renderList.indexOf(obj);
            if (i >= 0) probe.renderList.splice(i, 1);
          }
          obj.dispose();
          map.delete(key);
        }
  }
  const renderer = {
    engine,
    scene,
    info,
    domElement: canvas,
    capabilities: { getMaxAnisotropy: () => engine.getCaps().maxAnisotropy },
    getContext: () => canvas.getContext('webgl2'),
    getPixelRatio: () => ratio,
    setPixelRatio(r) {
      ratio = r;
      if (w) this.setSize(w, h);
    },
    setSize(width, height) {
      w = width;
      h = height;
      engine.setSize(Math.round(w * ratio), Math.round(h * ratio));
    },
    daylight(size = 1024) {
      sun.shadowFrustumSize = 96;
      sun.shadowMinZ = 1;
      sun.shadowMaxZ = 220;
      shadows = new ShadowGenerator(size, sun);
      shadows.usePercentageCloserFiltering = true;
      shadows.normalBias = 0.05;
      shadows.bias = 0.0003;
    },
    effects({ aa = true, probe: reflect = true, ao = false, grade = true, detail = true, ssr = false } = {}) {
      const pipe = new DefaultRenderingPipeline('day', true, scene, [camera]);
      pipe.fxaaEnabled = aa;
      pipe.sharpenEnabled = detail;
      pipe.imageProcessingEnabled = grade;
      if (grade) {
        pipe.imageProcessing.contrast = 1.03;
        pipe.imageProcessing.exposure = 1.32;
      }
      if (ao) {
        const contact = new SSAO2RenderingPipeline('contact', scene, { ssaoRatio: 0.5, blurRatio: 1 }, [
          camera,
        ]);
        contact.radius = 1.1;
        contact.totalStrength = 0.55;
        contact.base = 0.24;
      }
      if (ssr) new SSRRenderingPipeline('street', scene, [camera], false, Constants.TEXTURETYPE_HALF_FLOAT);
      if (reflect) {
        probe = new ReflectionProbe('street', 128, scene);
        probe.refreshRate = 20;
      }
    },
    render(root, view) {
      engine.beginFrame();
      camera.position.copyFromFloats(...view.position);
      camera.setTarget(new Vector3(...view.target));
      camera.minZ = view.near;
      camera.maxZ = view.far;
      camera.fov = (view.fov * Math.PI) / 180;
      scene.clearColor = root.background
        ? Color4.FromColor3(color(root.background))
        : new Color4(0.69, 0.83, 0.94, 1);
      scene.fogMode = Scene.FOGMODE_LINEAR;
      scene.fogStart = 60;
      scene.fogEnd = Math.min(view.far, 340);
      scene.fogColor = new Color3(scene.clearColor.r, scene.clearColor.g, scene.clearColor.b);
      sun.position
        .copyFrom(renderer.sunTarget ? new Vector3(...renderer.sunTarget) : camera.position)
        .subtractInPlace(sun.direction.scale(95));
      probe?.position.copyFrom(camera.position);
      sync(root);
      scene.render();
      engine.endFrame();
      info.render.calls = engine._drawCalls.current;
      info.render.triangles = scene.getActiveIndices() / 3;
      info.memory.geometries = scene.geometries.length;
      info.memory.textures = scene.textures.length;
    },
    async warm(root, view) {
      this.render(root, view);
      await scene.whenReadyAsync();
    },
    dispose() {
      scene.dispose();
      engine.dispose();
    },
  };
  engine.onContextLostObservable.add(() => renderer.onDeviceLost?.());
  return renderer;
}
