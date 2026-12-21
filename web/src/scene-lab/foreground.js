import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { unpackCar } from '../coachwork.js';
import { displayBays } from '../rivera-lab/display.js';

// Reuse the original high-detail body and running gear as a single
// parked assembly. Keep the city's poses, wheel contact, collisions,
// plate indices, paint, moving vehicles and the 48 m far LOD intact.
export async function foregroundCars({ scene, parkedModels, version }) {
  const loader = new GLTFLoader();
  await Promise.all(
    ['hatch', 'suv', 'sedan'].map(async (type) => {
      const model = parkedModels[type];
      if (!model?.paint?.attributes.doorJoints) return;
      const parts = [];
      scene.traverse((mesh) => {
        if (!mesh.userData.instanceLOD?.near || !mesh.name.startsWith('vehicle-')) return;
        const key = mesh.name.slice(8);
        if (key !== 'contact' && mesh.geometry === model[key]) parts.push([mesh, key]);
      });
      if (!parts.length) return;
      const file = './models/buceo/' + type + '-player.glb?v=' + encodeURIComponent(version);
      const asset = await loader.loadAsync(file);
      const close = unpackCar(asset.scene, type, false);
      for (const [mesh, key] of parts) {
        const hero = mesh.clone();
        hero.geometry = close[key];
        hero.userData.instanceLOD = { near: true, distance: 16 };
        mesh.userData.instanceLOD.minDistance = 16;
        hero.computeBoundingSphere();
        mesh.parent.add(hero);
      }
    })
  );
}

// Six surveyed panes. Shelf rows and fluorescent highlights come from
// the layout of the rectified display, never its pixels. The panes,
// stock and lights are at different depths. These offsets are estimates.
export function storefront(scene) {
  const mesh = scene.getObjectByName('Solano shop glazing');
  if (
    !mesh?.geometry.attributes.labPane ||
    displayBays(mesh.userData.shopOpenings).filter(Boolean).length !== 6
  )
    return;
  const mat = mesh.material,
    previous = mat.onBeforeCompile;
  const key = mat.customProgramCacheKey();
  mat.customProgramCacheKey = () => key + '|rivera-reveal';
  mat.onBeforeCompile = (shader, renderer) => {
    previous.call(mat, shader, renderer);
    const anchor = 'vec2 at=vPane+.14*slope/vSize;';
    if (!shader.fragmentShader.includes(anchor)) throw Error('Missing display shader');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        anchor,
        /* glsl */ `
      float day=1.-shopNight;
      float behind=mix(.14,.36,day);
      vec2 at=vPane+behind*slope/vSize;
      // A ray that has hit a jamb cannot see the shelf behind it.
      float inside=smoothstep(behind-.1,behind+.015,depth);
      float head=smoothstep(.742,.795,at.y);
      vec2 lampUV=vPane+.67*slope/vSize;
      vec2 ceilingLight=vec2(strip(lampUV.y-.885,.0038),strip(lampUV.y-.775,.004));
      float glow=dot(ceilingLight,vec2(.54,.27))*smoothstep(.47,.7,depth);
      totalEmissiveRadiance+=day*vec3(1.,.90,.63)*glow;
    `
      )
      .replace(
        'float reveal=smoothstep(.0,.15,min(edge.x,edge.y));',
        /* glsl */ `
        float reveal=smoothstep(.0,.15,min(edge.x,edge.y));
        float dayGain=inside*(1.-head)*(.86+.31*smoothstep(.23,.47,at.y));
        reveal*=mix(1.,dayGain,day);
      `
      );
  };
  mat.needsUpdate = true;
}
