import * as THREE from 'three';
import { masonryWeather } from '../masonry.js';
import {
  FACADE_VERTEX,
  FACADE_FRAGMENT_PARS,
  FACADE_FRAGMENT_MAIN,
  FACADE_NORMAL,
  FACADE_EMISSIVE,
} from '../facade.js';

// Regional GLBs carry heights, stable IDs and normals but no surveyed wall
// frontage, finish or shop permit. Feed the Buceo material illustrative
// attributes without splitting roofs and walls into separate draw calls.
const vertex = /* glsl */ `
  #include <begin_vertex>
  float base = (aInfo.x - 16384.) * .01;
  float heightM = aInfo.y * .01;
  float seed = aInfo.z / 4096.;
  float tint = fract(17. * seed);
  float tone = fract(23. * seed);
  bool tower = heightM > 16.;
  bool house = heightM < 8.;
  float style = tower ? (seed < .4 ? 3. : 2.) : (house ? 0. : 1.);
  float finish = tint < .18 ? 1. : (tint < .41 ? 2. : 0.);
  vec3 coat = mix(vec3(.64,.68,.68),vec3(.9,.86,.78),tone);
  if (seed < .28) coat = mix(vec3(.69,.54,.43),vec3(.94,.82,.65),tone);
  if (finish == 1.) coat = mix(vec3(.54,.32,.24),vec3(.81,.53,.37),tone);

  // Use measured height to fit complete upper stories below a coping.
  float levels = max(1.,floor((heightM-.35)/3.05+.5));
  float floorM = clamp((heightM-.35)/levels,2.75,3.55);
  vInfo = vec4(base,heightM,seed,tower ? 1. : 0.);
  vStyle = vec4(style,finish,floorM,max(3.,floorM));
  vRel = position.y-base;
  vFacadePos = (modelMatrix*vec4(position,1.)).xyz;
  vec2 n = normal.xz;
  n *= inversesqrt(max(dot(n,n),.0001));
  float angle = (aInfo.w-32768.)/10000.;
  bool facing = aInfo.w > 0. && dot(n,vec2(cos(angle),sin(angle))) > .65;
  float front = aInfo.w == 0. || facing ? 1. : 0.;
  if (facing && !house && seed < .32) front = 2.;
  bool roof = abs(normal.y) > .55;
  vCol = vec4(coat, roof ? -1. : front);

  // Tangent points to the viewer's right when seen from the street.
  // Local metres keep UV precision across the full EPSG:5382 window.
  vU = dot(position.xz-vec2(128.),vec2(n.y,-n.x));
  vMapUv = roof ? position.xz*.25 : vec2(vU,vRel)*.5;
`;

function compile(shader) {
  masonryWeather(shader);
  Object.assign(shader.uniforms, this.uniforms);
  shader.vertexShader = FACADE_VERTEX + shader.vertexShader.replace('#include <begin_vertex>', vertex);
  // Keep Three's metalnessFactor in scope for the lighting chunks. A roof
  // uses a matte coat and never contributes to the window reflection mask.
  const wall = FACADE_FRAGMENT_MAIN.replace(
    '#include <metalnessmap_fragment>',
    `
    #include <metalnessmap_fragment>
    bool isFacade = vCol.w >= 0.;
    facadeWin = 0.;
    facadeCell = vec2(0.);
    if (!isFacade) {
      diffuseColor.rgb *= mix(vec3(.85,.91,1.),vec3(1.7,1.42,1.16),vInfo.z);
      roughnessFactor = .92;
    } else
  `
  );
  shader.fragmentShader =
    FACADE_FRAGMENT_PARS +
    shader.fragmentShader
      .replace('#include <metalnessmap_fragment>', wall)
      .replace('#include <normal_fragment_maps>', `if (isFacade) { ${FACADE_NORMAL} }`)
      .replace('#include <emissivemap_fragment>', `if (isFacade) { ${FACADE_EMISSIVE} }`);
}

// A nearby point on the survey route approximates which wall faces the
// street. Do not infer shops far from the trace or reuse Buceo addresses.
function bearing(points, x, y) {
  let best = 35 * 35,
    angle = 0;
  for (const point of points) {
    const dx = point[0] - x,
      dz = y - point[1];
    const d = dx * dx + dz * dz;
    if (d < best) {
      best = d;
      angle = 32768 + Math.round(10000 * Math.atan2(dz, dx));
    }
  }
  return angle;
}

function describe(mesh, points, [east, north]) {
  const g = mesh.geometry;
  if (!g.boundingBox) g.computeBoundingBox();
  const { min, max } = g.boundingBox;
  const x = east + (min.x + max.x) / 2,
    y = north - (min.z + max.z) / 2;
  const id = mesh.userData.name || mesh.name;
  const seed = parseInt(id.slice(-3), 16) & 4095;
  // Eight bytes per vertex, matching S16's two floats. The corridor has
  // centimetre resolution here. Positions and normals are never edited.
  const data = new Uint16Array(g.attributes.position.count * 4);
  const base = 16384 + Math.round(100 * min.y);
  const height = Math.round(100 * (max.y - min.y));
  const angle = bearing(points, x, y);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = base;
    data[i + 1] = height;
    data[i + 2] = seed;
    data[i + 3] = angle;
  }
  g.setAttribute('aInfo', new THREE.BufferAttribute(data, 4));
}

export async function facades17({ renderer, route }) {
  const points = route?.points.filter((_, i) => i % 3 === 0) ?? [];
  const loader = new THREE.TextureLoader().setPath('./textures/');
  const maps = await Promise.all(
    ['clay_plaster_diff', 'clay_plaster_nor', 'brick_wall_02_diff', 'brick_wall_02_nor'].map(async (name) => {
      const t = await loader.loadAsync(name + '_1k.jpg');
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      if (name.endsWith('_diff')) t.colorSpace = THREE.SRGBColorSpace;
      return t;
    })
  );
  const [map, plaster, brick, brickNormal] = maps;
  const material = new THREE.MeshStandardMaterial({ map, roughness: 0.85, side: THREE.DoubleSide });
  // Expose the extra samplers to the stream's reference-counted inventory.
  material.uniforms = {
    uNight: { value: 0 },
    uBrick: { value: brick },
    uBrickNor: { value: brickNormal },
    uPlasterNor: { value: plaster },
  };
  material.userData.corridorGlass = 'facadeWin';
  material.onBeforeCompile = compile;
  let attached = false;
  return {
    style(group, task) {
      if (task.layer !== 'buildings') return;
      group.traverse((mesh) => {
        if (!mesh.isMesh || mesh.material.map) return;
        describe(mesh, points, task.tile.origin);
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.material = material;
        attached = true;
      });
    },
    dispose() {
      // Once attached, the last streamed layer releases these resources.
      if (!attached) {
        material.dispose();
        for (const map of maps) map.dispose();
      }
    },
  };
}
