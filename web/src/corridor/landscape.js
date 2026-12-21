import * as THREE from 'three';
import { buildTrees } from '../props.js';

// The regional meshes have no surveyed facade attributes. Use a lightweight
// illustrative finish in the corridor only. Floor heights and colour seeds
// survive geometry batching, without a separate draw for every building.
function facade(shader) {
  const varying = 'varying vec3 vWall; varying vec2 vHouse;\n';
  shader.vertexShader =
    'attribute vec2 house;\n' +
    varying +
    shader.vertexShader.replace(
      '#include <begin_vertex>',
      `
      #include <begin_vertex>
      vWall = position;
      vHouse = house;
    `
    );
  shader.fragmentShader =
    varying +
    shader.fragmentShader.replace(
      '#include <color_fragment>',
      `
    #include <color_fragment>
    vec3 face = normalize(cross(dFdx(vWall),dFdy(vWall)));
    float id = vHouse.y;
    vec2 cell = vec2(abs(face.x)>abs(face.z)?vWall.z:vWall.x, vWall.y-vHouse.x);
    cell /= vec2(2.45+id,3.15);
    cell.x += id;
    vec2 halfPixel = max(fwidth(cell)*.6,vec2(.001));
    vec2 uvCell = fract(cell);
    vec2 edge = abs(uvCell-vec2(.5,.54));
    vec2 frame = 1.-smoothstep(vec2(.25,.265)-halfPixel,vec2(.25,.265)+halfPixel,edge);
    vec2 glass = 1.-smoothstep(vec2(.22,.235)-halfPixel,vec2(.22,.235)+halfPixel,edge);
    float pane = smoothstep(.008-halfPixel.x,.008+halfPixel.x,edge.x);
    float fade = 1.-smoothstep(.05,.2,max(halfPixel.x,halfPixel.y));
    vec3 plaster = mix(vec3(.78,.71,.58),vec3(.44,.52,.56),id);
    if(id<.24) plaster=mix(vec3(.46,.21,.125),vec3(.86,.69,.45),id*4.);
    vec3 wall = plaster*(.68+.32*smoothstep(.0,.6,cell.y));
    wall *= 1.-.17*(1.-smoothstep(.012-halfPixel.y,.012+halfPixel.y,uvCell.y))*fade;
    float shade = fract(sin(dot(floor(cell),vec2(32.17,12.03)))*132.73);
    vec3 windowColor = mix(vec3(.025,.05,.065),vec3(.21,.32,.42),shade*uvCell.y);
    if(shade>.76) windowColor=mix(windowColor,plaster*.63,step(.48,uvCell.y));
    wall = mix(wall,vec3(.21,.20,.18),frame.x*frame.y*fade);
    wall = mix(wall,windowColor,glass.x*glass.y*pane*fade);
    diffuseColor.rgb = abs(face.y)>.55 ? plaster*.63 : wall;
  `
    );
}

// Reuse the game's low-detail vegetation at the heights and positions
// encoded by the GLB. Only replace known tree prototypes, never street lamps.
function trees(group) {
  const parts = group.children.filter((m) => m.userData.prototype === 'tree');
  if (!parts.length) return;
  const t = parts[0],
    points = [],
    mat = new THREE.Matrix4();
  const pos = new THREE.Vector3(),
    q = new THREE.Quaternion(),
    scale = new THREE.Vector3();
  for (let i = 0; i < t.count; i++) {
    t.getMatrixAt(i, mat);
    mat.decompose(pos, q, scale);
    points.push([pos.x, -pos.z, pos.y, scale.y, scale.x, '']);
  }
  group.remove(...parts);
  const batches = buildTrees(points, { default: [0.094, 0.21, 0.06] });
  for (const mesh of batches) {
    if (mesh.userData.instanceLOD.near) {
      mesh.geometry.dispose();
      mesh.dispose();
    } else group.add(mesh);
  }
}

function paving(mesh, texture, scale) {
  const p = mesh.geometry.attributes.position;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    uv[i * 2] = p.getX(i) / scale;
    uv[i * 2 + 1] = p.getZ(i) / scale;
  }
  mesh.geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  mesh.material.map = texture;
  mesh.material.metalness = 0;
  mesh.material.roughness = 0.92;
  mesh.material.color.set(0xffffff);
}

export async function landscape(scene, renderer, materialsOnly = false) {
  const loader = new THREE.TextureLoader().setPath('./textures/');
  const [road, walk, grass] = await Promise.all(
    ['asphalt_02', 'concrete_tiles', 'leafy_grass'].map(async (name) => {
      const map = await loader.loadAsync(name + '_diff_1k.jpg');
      map.wrapS = map.wrapT = THREE.RepeatWrapping;
      map.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
      map.colorSpace = THREE.SRGBColorSpace;
      return map;
    })
  );
  const materials = {
    style(group, { layer }) {
      if (layer === 'props') trees(group);
      group.traverse((mesh) => {
        if (!mesh.isMesh) return;
        mesh.receiveShadow = true;
        mesh.castShadow = layer === 'buildings' || layer === 'props';
        if (layer === 'streets') {
          if (mesh.name === 'road') paving(mesh, road, 8);
          else paving(mesh, walk, 4);
        }
        if (layer === 'terrain') paving(mesh, grass, 8);
        if (layer === 'buildings') {
          const g = mesh.geometry;
          if (!g.boundingBox) g.computeBoundingBox();
          const attr = new Float32Array(g.attributes.position.count * 2);
          const seed = parseInt(mesh.name.slice(-4), 16) / 65535;
          for (let i = 0; i < attr.length; i += 2) {
            attr[i] = g.boundingBox.min.y;
            attr[i + 1] = seed;
          }
          g.setAttribute('house', new THREE.BufferAttribute(attr, 2));
          mesh.material.onBeforeCompile = facade;
        }
      });
    },
  };
  if (materialsOnly) return materials;
  scene.background = new THREE.Color(0xd4e6ee);
  scene.fog = new THREE.Fog(0xd4e6ee, 60, 195);
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(365, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: `varying vec3 direction;
    void main(){direction=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec3 direction;
    void main(){
      float y=smoothstep(0.,.64,normalize(direction).y);
      gl_FragColor=vec4(mix(vec3(.66,.79,.86),vec3(.082,.34,.64),sqrt(y)),1.);
      #include <colorspace_fragment>
    }`,
    })
  );
  const sun = new THREE.DirectionalLight(0xffedcf, 2.45);
  scene.add(sky, sun, sun.target, new THREE.HemisphereLight(0xd9edff, 0xffdfc1, 1.75));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left: -42, right: 42, top: 42, bottom: -42, near: 1, far: 175 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.normalBias = 0.065;
  sun.shadow.bias = -0.00025;
  const offset = new THREE.Vector3(36, 78, -44);
  return {
    ...materials,
    follow(p) {
      sky.position.copy(p);
      sun.target.position.copy(p);
      sun.position.copy(p).add(offset);
    },
  };
}
