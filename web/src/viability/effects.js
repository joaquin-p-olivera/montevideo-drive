import * as THREE from 'three';
import { CubeRenderTarget, MeshBasicNodeMaterial } from 'three/webgpu';
import { texture, uv, vec2 } from 'three/tsl';

// Each street wall triangle with a horizontal bottom edge owns that edge.
// City data is east, north, elevation. Render coordinates are east, up, -north.
export function shopBays({ arrays: a, buildings }) {
  const p = a.wall_pos,
    bays = [];
  for (let i = 0; i < p.length; i += 9) {
    const id = a.wall_bld[i / 3],
      b = buildings[id];
    if (!b[11] || !a.wall_front[i / 3]) continue;
    for (let j = i; j < i + 9; j += 3) {
      const k = j === i + 6 ? i : j + 3;
      if (Math.abs(p[j + 2] - b[0]) > 0.05 || Math.abs(p[k + 2] - b[0]) > 0.05) continue;
      const dx = p[k] - p[j],
        dy = p[k + 1] - p[j + 1],
        length = Math.hypot(dx, dy);
      if (length < 1.3) continue;
      const count = Math.ceil(length / 3.4),
        height = Math.min(b[10], b[1]) - 0.75;
      if (height < 1) continue;
      for (let slot = 0; slot < count; slot++) {
        const t = (slot + 0.5) / count;
        bays.push({
          id,
          x: p[j] + t * dx,
          z: -p[j + 1] - t * dy,
          y: b[0] + 0.42 + height / 2,
          yaw: Math.atan2(dy, dx),
          width: length / count - 0.12,
          height,
        });
      }
    }
  }
  return bays;
}

// Shared shelf pattern with a lit strip at the top of the window.
function shelves() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const c = canvas.getContext('2d');
  c.fillStyle = '#172029';
  c.fillRect(0, 0, 128, 128);
  c.fillStyle = '#fff6cf';
  c.fillRect(8, 8, 112, 3);
  const colors = ['#8a5044', '#646756', '#957e4d', '#725349'];
  for (let j = 0; j < 3; ++j) {
    const y = 68 + j * 19;
    for (let i = 0; i < 14; ++i) {
      c.fillStyle = colors[(i + j) % colors.length];
      c.fillRect(2 + i * 9, y - 10, 7, 10);
    }
    c.fillStyle = '#9a8b6d';
    c.fillRect(0, y, 128, 2);
  }
  c.fillStyle = '#24262a';
  c.fillRect(62, 0, 4, 128);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

function displays(scene, bays, envMap) {
  const panes = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(),
    new THREE.MeshBasicMaterial({
      map: shelves(),
      envMap,
      combine: THREE.MixOperation,
      reflectivity: 0.42,
    }),
    bays.length
  );
  const frames = new THREE.InstancedMesh(
    new THREE.BoxGeometry(),
    new THREE.MeshStandardMaterial({ color: 0x2d353e, metalness: 0.32, roughness: 0.52 }),
    bays.length
  );
  panes.name = 'shop-glass';
  frames.name = 'shop-frames';
  const m = new THREE.Object3D();
  bays.forEach(({ x, y, z, width, height, yaw }, i) => {
    m.rotation.y = yaw;
    m.position.set(x, y, z);
    m.translateZ(0.07);
    m.scale.set(width, height, 0.12);
    m.updateMatrix();
    frames.setMatrixAt(i, m.matrix);
    m.translateZ(0.063);
    m.scale.set(width - 0.11, height - 0.11, 1);
    m.updateMatrix();
    panes.setMatrixAt(i, m.matrix);
  });
  scene.add(frames, panes);
}

// Match the same five linear-light taps in WebGL (GLSL) and WebGPU (TSL).
// A bounded unsharp mask restores some texture contrast after minification.
function sharpen(target, gpu) {
  const step = new THREE.Vector2(1 / target.width, 1 / target.height);
  if (gpu) {
    const mat = new MeshBasicNodeMaterial({ depthWrite: false, depthTest: false });
    // WebGPU render target texture coordinates start at the top left.
    const p = vec2(uv().x, uv().y.oneMinus()),
      x = vec2(step.x, 0),
      y = vec2(0, step.y);
    const read = (at) => texture(target.texture, at).rgb;
    const base = read(p);
    const mean = read(p.add(x))
      .add(read(p.sub(x)))
      .add(read(p.add(y)))
      .add(read(p.sub(y)))
      .mul(0.25);
    mat.colorNode = base.add(base.sub(mean).mul(0.3).clamp(-0.04, 0.04)).clamp(0, 1);
    return mat;
  }
  return new THREE.ShaderMaterial({
    depthWrite: false,
    depthTest: false,
    uniforms: { source: { value: target.texture }, pixel: { value: step } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }',
    fragmentShader: `
      uniform sampler2D source;
      uniform vec2 pixel;
      varying vec2 vUv;
      void main(){
        vec2 x=vec2(pixel.x,0.), y=vec2(0.,pixel.y);
        vec3 base=texture2D(source,vUv).rgb;
        vec3 mean=.25*(texture2D(source,vUv+x).rgb+texture2D(source,vUv-x).rgb+
          texture2D(source,vUv+y).rgb+texture2D(source,vUv-y).rgb);
        gl_FragColor=vec4(clamp(base+clamp(.30*(base-mean),-.04,.04),0.,1.),1.);
        #include <colorspace_fragment>
      }`,
  });
}

export async function effects({ scene, city, camera, renderer, backend }) {
  const gpu = backend === 'webgpu';
  const { x, y } = renderer.getDrawingBufferSize(new THREE.Vector2());
  const target = new THREE.RenderTarget(x, y);
  const cube = gpu ? new CubeRenderTarget(128) : new THREE.WebGLCubeRenderTarget(128);
  const screen = new THREE.Scene();
  const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 2);
  ortho.position.z = 1;
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), sharpen(target, gpu));
  screen.add(quad);
  function dispose() {
    quad.geometry.dispose();
    quad.material.dispose();
    target.dispose();
    cube.dispose();
  }
  try {
    // One local probe on Solano López. Reflected directions follow the camera, but
    // there is no per-frame capture, parallax correction or moving reflection.
    const probe = new THREE.CubeCamera(0.3, 180, cube);
    probe.position.set(-97.92, 16.6, -201.6);
    probe.update(renderer, scene);
    displays(scene, shopBays(city), cube.texture);
  } catch (error) {
    dispose();
    throw error;
  }
  return {
    render() {
      const output = renderer.getRenderTarget();
      renderer.setRenderTarget(target);
      try {
        renderer.render(scene, camera);
      } finally {
        renderer.setRenderTarget(output);
      }
      renderer.render(screen, ortho);
    },
    dispose,
  };
}
