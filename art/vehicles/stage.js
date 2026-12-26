// A lighting test, not a map reconstruction. All street assets are repository fixtures.
import {
  RawTexture,
  GlowLayer,
  SpotLight,
  MeshBuilder,
  StandardMaterial,
  Texture,
  Color3,
  ImportMeshAsync,
  ReflectionProbe,
  Quaternion,
  Vector3,
  Mesh,
} from '@babylonjs/core';

export function pavement(scene, floor) {
  const mat = floor.material;
  mat.diffuseColor = new Color3(0.84, 0.86, 0.91);
  mat.diffuseTexture = new Texture('asphalt_02_diff_1k.jpg', scene);
  mat.bumpTexture = new Texture('asphalt_02_nor_1k.jpg', scene);
  mat.bumpTexture.level = 0.19;
  for (const tex of [mat.diffuseTexture, mat.bumpTexture]) {
    tex.uScale = tex.vScale = 33;
    tex.wAng = 0.21;
    tex.uOffset = 0.16;
    tex.vOffset = 0.26;
    tex.anisotropicFilteringLevel = 8;
  }
}

export async function street(scene, shadows, floor) {
  const surfaces = [floor];
  const groups = new Map();
  function box(key, x, y, z, width, height, depth) {
    const part = MeshBuilder.CreateBox('fixture', { width, height, depth }, scene);
    part.position.set(x, y, z);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(part);
  }
  const assets = new Map();
  async function place(file, x, y, z, angle, cast = false) {
    if (!assets.has(file)) {
      const { meshes } = await ImportMeshAsync('./' + file + '.glb', scene);
      assets.set(
        file,
        meshes.filter((m) => m.getTotalIndices())
      );
    }
    for (const source of assets.get(file)) {
      source.setEnabled(false);
      const part = source.clone('street', null, true);
      part.setEnabled(true);
      part.rotationQuaternion = Quaternion.RotationAxis(Vector3.Up(), angle);
      part.position.set(x, y, z);
      part.receiveShadows = true;
      if (cast) shadows.addShadowCaster(part);
      surfaces.push(part);
    }
  }
  for (const side of [-1, 1]) {
    const angle = side === 1 ? Math.PI : 0;
    box('walk', 0, 0.065, side * 7.4, 110, 0.13, 4.8);
    box('curb', 0, 0.072, side * 4.97, 110, 0.144, 0.19);
    for (let i = -4; i <= 4; i++) {
      await place(
        'tree-' + [273, 297, 172][(i + 5) % 3] + '-1',
        i * 9 + side * 1.7 + 0.8 * Math.sin(i * 21),
        0.13,
        side * 5.77,
        i * 2.42 + side,
        true
      );
    }
    for (let i = -8; i <= 8; i++) {
      const x = i * 5.4;
      const floors = 3 + (Math.floor((i + 8) / 3) % 3);
      const key = Math.floor((i + 8) / 3) % 2 ? 'sand' : 'stone';
      box(key, x, 1.94 + floors * 1.5, side * 12.55, 5.41, 3.62 + floors * 3, 3.8);
      await place(i % 3 ? 'books-1' : 'coffee-1', x, 0.13, side * 9.49, angle);
      for (let j = 0; j < floors; j++) {
        const y = 3.75 + 3 * j;
        box(key, x, y + 1.5, side * 10.43, 5.405, 3, 1.68);
        box('ledge', x, y, side * 9.13, 5.4, 0.19, 1.01);
        box('rail', x, y + 0.95, side * 8.65, 5.4, 0.045, 0.045);
        for (const a of [-1, 1]) {
          box('pane', x + a * 1.24, y + 1.15, side * 9.545, 2.12, 2.27, 0.09);
          box('rail', x + a * 1.24, y + 1.15, side * 9.48, 0.065, 2.27, 0.035);
        }
        for (let k = -4; k <= 4; k++) box('rail', x + 0.6 * k, y + 0.48, side * 8.65, 0.035, 0.97, 0.035);
      }
    }
    for (let i = -8; i <= 8; i++) box('line', i * 5 + 0.45, 0.001, side * 1.87, 1.67, 0.002, 0.112);
  }
  box('line', 3.65, 0.001, 0, 0.29, 0.002, 9.6);
  for (const [key, parts] of groups) {
    const mesh = Mesh.MergeMeshes(parts, true, true);
    const mat = new StandardMaterial(key, scene);
    const palette = {
      pane: '#28313a',
      walk: '#a49581',
      stone: '#aca89c',
      sand: '#947963',
      rail: '#373b3b',
      curb: '#adab9f',
      ledge: '#b5aea3',
      line: '#bdbba9',
    };
    mat.diffuseColor = Color3.FromHexString(palette[key]).scale(0.55);
    mat.specularColor = Color3.Black();
    if (key === 'walk') {
      mat.diffuseTexture = new Texture('concrete_tiles_diff_1k.jpg', scene);
      mat.diffuseTexture.uScale = 59;
      mat.diffuseTexture.vScale = 2.6;
      mat.diffuseColor.set(0.78, 0.75, 0.71);
    }
    mesh.material = mat;
    mesh.receiveShadows = true;
    surfaces.push(mesh);
  }
  const probe = new ReflectionProbe('canopy', 512, scene, true, false);
  probe.renderList.push(...surfaces);
  probe.position.set(0, 1.25, 0);
  probe.refreshRate = 0;
  return probe;
}

// A soft underbody occlusion patch and four tight contact lobes. The
// directional shadow alone loses these where the car enters tree shade.
export function contactMaterial(scene) {
  const size = 256;
  const pixels = new Uint8Array(size * size * 4);
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++) {
      const x = Math.abs(i / size - 0.5) * 5.6,
        z = Math.abs(j / size - 0.5) * 3.1;
      const base = 0.85 * Math.exp(-((x / 2.13) ** 8 + (z / 0.91) ** 6));
      const tyre = 0.98 * Math.exp(-(((x - 1.3) / 0.21) ** 2 + ((z - 0.738) / 0.14) ** 2));
      pixels[(j * size + i) * 4 + 3] = Math.round(255 * (base + tyre - base * tyre));
    }
  const mat = new StandardMaterial('contact', scene);
  mat.diffuseTexture = RawTexture.CreateRGBATexture(pixels, size, size, scene, true);
  mat.diffuseTexture.hasAlpha = true;
  mat.useAlphaFromDiffuseTexture = true;
  mat.disableLighting = true;
  return mat;
}

// Warm low sun and cold skylight for checking the fleet's night identification.
export function evening(scene, sun, sky, floor, root) {
  scene.clearColor.set(0.39, 0.47, 0.61, 1);
  scene.fogColor.set(0.55, 0.49, 0.48);
  scene.fogDensity = 0.024;
  sun.direction.set(-0.84, -0.31, -0.37);
  sun.position.set(15.12, 5.58, 6.66);
  sun.intensity = 2.65;
  sun.diffuse.set(1, 0.58, 0.29);
  sun.specular.set(1, 0.68, 0.42);
  sky.intensity = 0.52;
  sky.diffuse.set(0.44, 0.65, 1);
  scene.environmentIntensity = 0.27;
  floor.material.specularColor.set(0.17, 0.16, 0.15);
  floor.material.specularPower = 32;
  for (const child of root.getChildMeshes()) {
    const mat = child.material;
    if (child.name === 'Lights') mat.emissiveColor.set(0.98, 0.85, 0.65);
    if (child.name === 'Tail') mat.emissiveColor.set(0.85, 0.012, 0.002);
    if (child.name === 'Dispatch') mat.emissiveColor.set(1.09, 0.79, 0.47);
    if (child.name === 'Paint') mat.environmentIntensity = 1.21;
  }
  for (const side of [-1, 1]) {
    const beam = new SpotLight(
      'dipped',
      new Vector3(2.114, 0.645, 0.609 * side),
      new Vector3(1, -0.18, 0.1 * side),
      0.92,
      3,
      scene
    );
    beam.diffuse.set(1, 0.83, 0.56);
    beam.intensity = 8;
    beam.range = 10;
    beam.parent = root;
    beam.includedOnlyMeshes = [floor];
  }
  const glow = new GlowLayer('lamp glow', scene, { blurKernelSize: 35 });
  glow.intensity = 0.24;
  for (const mesh of root.getChildMeshes())
    if (['Lights', 'Tail', 'Dispatch'].includes(mesh.name)) glow.addIncludedOnlyMesh(mesh);
  scene.imageProcessingConfiguration.contrast = 1.13;
}
