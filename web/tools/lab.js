import { buildTrees, pruneTrees, buildParkedCars } from '../src/props.js';
import { loadCarModels, carMaterials } from '../src/cars.js';
import { orientParked } from '../src/street-rules.js';
import { treeTextures } from '../src/tree-textures.js';
import { roadSampler } from '../src/wheel-contact.js';
import { Ground, loadCity } from '../src/data.js';
import * as T from 'engine';
// esbuild resolves the renderer, material and target for each probe.
const mode = PROBE;
const gpu = mode.startsWith('gpu');
async function run() {
  const r = new Renderer({ antialias: false });
  if (r.init) await r.init();
  const backend = r.backend?.isWebGPUBackend ? 'WebGPU' : r.isWebGLRenderer ? 'WebGLRenderer' : 'fallback';
  const cam = new T.PerspectiveCamera(60, 640 / 360, 0.3, 1500);
  cam.position.set(-80, 19, -179);
  cam.lookAt(-90, 20, -191);
  r.setSize(640, 360);
  document.body.appendChild(r.domElement);
  const scene = new T.Scene();
  scene.background = new T.Color(0xbadaeb);
  const sun = new T.DirectionalLight(0xfff6ea, 2.4);
  sun.position.set(2, 3, -1);
  scene.add(sun, new T.HemisphereLight(0xfffffe, 0x968678, 1.5));
  const city = await loadCity('./assets');
  const ground = new Ground(city),
    a = city.arrays;
  ground.roadAt = roadSampler(a);
  let tris = 0,
    patched = 0;
  for (let [key, idx, tex, color] of [
    ['road', 'road', 'asphalt_02', 0xffffff],
    ['road', 'road_concrete', 'concrete_pavement', 0xffffff],
    ['sidewalk', 'sidewalk', 'concrete_tiles', 0xffffff],
    ['wall', null, null, 0xcfb998],
    ['roof', 'roof', null, 0xb59372],
  ]) {
    const pos = a[key + '_pos'].slice(),
      uv = [];
    for (let i = 0; i < pos.length; i += 3) {
      uv.push(pos[i] / 3, pos[i + 1] / 3);
      [pos[i + 1], pos[i + 2]] = [pos[i + 2], -pos[i + 1]];
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(pos, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    if (idx) g.setIndex(new T.BufferAttribute(a[idx + '_idx'], 1));
    tris += (g.index?.count ?? g.attributes.position.count) / 3;
    g.computeVertexNormals();
    const m = new Material({ color, side: T.DoubleSide });
    m.onBeforeCompile = (shader) => {
      patched++;
      if (tex && mode.endsWith('-patch'))
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <map_fragment>',
          '#include <map_fragment>\n diffuseColor.rgb *= vec3(.56,.77,.95);'
        );
    };
    if (tex) {
      const t = await new T.TextureLoader().loadAsync('./textures/' + tex + '_diff_1k.jpg');
      t.colorSpace = T.SRGBColorSpace;
      t.wrapS = t.wrapT = T.RepeatWrapping;
      m.map = t;
    }
    if (mode === 'gpu-tsl' && tex) {
      const { texture, vec3 } = await import('three/tsl');
      m.colorNode = texture(m.map).rgb.mul(vec3(0.56, 0.77, 0.95));
    }
    scene.add(new T.Mesh(g, m));
  }
  // Compare the same local transforms and actual fleet/crown geometry.
  // Keep both paths on stock materials. The wind, plate atlas and contact
  // shader need a separate TSL port, so omit those parts on both sides.
  const props = await (await fetch('./assets/props.json')).json();
  const nearby = ([x, y]) => Math.hypot(x - cam.position.x, y + cam.position.z) < 70;
  const cars = orientParked(props.cars, props.network).filter(nearby);
  const trees = pruneTrees(props.trees).filter(nearby);
  const detail = await treeTextures();
  if (!detail.bark?.normalMap || !detail.foliage.ash) throw Error('Missing street tree textures');
  const groups = [
    ...buildTrees(trees, props.species, detail),
    ...buildParkedCars(cars, await loadCarModels(), props.stops, ground),
  ];
  for (const source of groups) {
    const m = source.material;
    if (
      !source.userData.instanceLOD?.near ||
      !source.count ||
      m === carMaterials.plate ||
      m === carMaterials.contact
    )
      continue;
    const material = new Material({
      normalMap: m.normalMap,
      roughnessMap: m.roughnessMap,
      aoMap: m.aoMap,
      normalScale: m.normalScale,
      aoMapIntensity: m.aoMapIntensity,
      map: m.map,
      color: m.color,
      vertexColors: m.vertexColors,
      side: m.side,
      alphaTest: m.alphaTest,
      metalness: m.metalness,
      roughness: m.roughness,
    });
    const mesh = new T.InstancedMesh(source.geometry, material, source.count);
    mesh.instanceMatrix.copy(source.instanceMatrix);
    mesh.instanceColor = source.instanceColor?.clone() ?? null;
    const g = source.geometry;
    tris += (source.count * (g.index?.count ?? g.attributes.position.count)) / 3;
    scene.add(mesh);
  }
  const rt = new Target(640, 360, {
    type: T.UnsignedByteType,
    colorSpace: T.SRGBColorSpace,
  });
  r.setRenderTarget(rt);
  r.render(scene, cam);
  const pixels = new Uint8Array(640 * 360 * 4);
  window.pix = !gpu
    ? await r.readRenderTargetPixelsAsync(rt, 0, 0, 640, 360, pixels)
    : await r.readRenderTargetPixelsAsync(rt, 0, 0, 640, 360);
  window.result = {
    backend,
    tris,
    trees: trees.length,
    cars: cars.length,
    patched,
    adapter: r.backend?.device?.adapterInfo?.architecture,
  };
}
run().catch((e) => (window.result = { error: e.stack }));
