import * as THREE from 'three';

// Load only once per page. The procedural materials remain usable offline
// if the extra files are missing from a deployment.
export async function treeTextures() {
  const loader = new THREE.TextureLoader().setPath('./textures/trees/');
  const names = [
    'willow_color_1k.jpg',
    'willow_normal_1k.jpg',
    'willow_roughness_1k.jpg',
    'willow_ao_1k.jpg',
    'ash_color.png',
    'oak_color.png',
    'pine_color.png',
  ];
  const textures = await Promise.all(names.map((name) => loader.loadAsync(name).catch(() => null)));
  const [map, normalMap, roughnessMap, aoMap, ash, oak, pine] = textures;
  const foliage = {};
  for (const [name, source] of Object.entries({ ash, oak, pine })) {
    if (source) {
      foliage[name] = spray(source.image);
      source.dispose();
    }
  }
  const bark = { map, normalMap, roughnessMap, aoMap };
  for (const t of Object.values(bark))
    if (t) {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = 4;
    }
  if (map) map.colorSpace = THREE.SRGBColorSpace;
  return { bark: map ? bark : null, foliage };
}

// Radial sprays keep the stem bases together. Several sizes break up
// the silhouette and keep enough coverage when sampled at lower mip levels.
function spray(image) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1024;
  const ctx = canvas.getContext('2d');
  ctx.translate(512, 512);
  for (let i = 0; i < 13; i++) {
    ctx.rotate(2.39996);
    // Short side shoots leave gaps between the longer branch tips.
    const length = 488 - ((i * 71) % 150) - (i % 3 === 1 ? 95 : 0);
    ctx.save();
    ctx.rotate(0.18 * Math.sin(i * 5.2));
    ctx.scale(i % 2 ? -0.93 : 0.96, 1);
    const w = (length * image.width) / image.height;
    ctx.drawImage(image, -w / 2, -length, w, length);
    ctx.restore();
  }
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
