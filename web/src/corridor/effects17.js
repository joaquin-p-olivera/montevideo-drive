import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { SceneGTAOPass } from '../normal-pass.js';
import { compactSMAA, daylightDetail } from '../compact-smaa.js';
import { urbanLight } from '../urban-light.js';
import { filmLUT } from '../weather.js';
import { daylightBalance } from '../motion-look.js';
import { carMaterials } from '../cars.js';

// GTAO owns the normal and depth targets read by urbanLight, including TAA.
// The local cube and SMAA remain independent of those buffers.
export function effectFlags(params) {
  const skip = new Set((params.get('skip') || '').split(','));
  const ao = !skip.has('ao'),
    aa = !skip.has('aa'),
    probe = !skip.has('reflections');
  return {
    ao,
    probe,
    aa,
    ssr: ao && probe,
    bounce: ao && !skip.has('light'),
    taa: ao && aa,
    detail: aa && !skip.has('detail'),
    grade: !skip.has('grade'),
  };
}

// Daytime specialization of Buceo's final display-space grade. Keep its LUT,
// highlight shoulder and solar split tones after ACES and before temporal AA.
function gradeDay(sunDir, sunlight) {
  const { low, high } = daylightBalance(sunDir.y, 0, sunlight);
  const pass = new ShaderPass({
    uniforms: {
      tDiffuse: { value: null },
      uFilm: { value: null },
      balance: { value: new THREE.Vector2(low, high) },
      warm: { value: 1 - 0.6 * THREE.MathUtils.smoothstep(Math.asin(sunDir.y), 0.05, 0.6) },
    },
    vertexShader: `
      varying vec2 vUv;
      void main(){vUv=uv; gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader: `
      uniform highp sampler3D uFilm;
      uniform sampler2D tDiffuse;
      uniform vec2 balance;
      uniform float warm;
      varying vec2 vUv;
      void main() {
        vec3 c=texture2D(tDiffuse,vUv).rgb;
        vec3 weights=vec3(.2126,.7152,.0722);
        float l=dot(c,weights);
        c=mix(vec3(l),c,1.085);
        c=mix(c,c*c*(3.-2.*c),.305);
        vec3 highlight=mix(vec3(1.),vec3(1.06,1.01,.92),warm);
        c*=mix(mix(vec3(.92,.98,1.06),highlight,smoothstep(.1,.8,l)),vec3(1.),.55);
        c=mix(c,texture(uFilm,(clamp(c,0.,1.)*16.+.5)/17.).rgb,.88);
        float shoulder=smoothstep(.56,.93,l)*(1.-smoothstep(.93,1.,l));
        c*=1.-.067*shoulder;
        float shade=(1.-smoothstep(.18,.55,l))*smoothstep(.04,.18,l);
        float sunlit=smoothstep(.42,.76,l)*(1.-smoothstep(.84,.99,l));
        c*=1.+shade*vec3(-.078,.005,.105)*(balance.x+.55*balance.y)
             +sunlit*vec3(.048,.012,-.073)*balance.x;
        float solar=clamp(balance.x+balance.y,0.,1.);
        float tone=dot(c,weights);
        float chroma=max(c.r,max(c.g,c.b))-min(c.r,min(c.g,c.b));
        float toe=smoothstep(.012,.135,tone)*(1.-smoothstep(.14,.46,tone));
        float mid=smoothstep(.16,.62,tone)*(1.-smoothstep(.62,.96,tone));
        c=mix(c,vec3(tone),solar*(.047+.115*smoothstep(.18,.63,chroma)));
        c+=solar*(vec3(.026,.032,.039)*toe+vec3(.024,.013,-.002)*mid);
        vec2 d=vUv-.5;
        gl_FragColor=vec4(clamp(c*(1.-.22*dot(d,d)),0.,1.),1.);
      }`,
  });
  pass.uniforms.uFilm.value = filmLUT();
  return pass;
}

// Only one face per update, including at startup and after a camera cut.
// The active cube is never bound as a draw target. The moving car, trees
// and other props are excluded from the captures along with their lights.
export function corridorProbe({ scene, camera, renderer, car, measure }) {
  const target = () =>
    new THREE.WebGLCubeRenderTarget(128, {
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
    });
  let front = target(),
    back = target(),
    face = 0,
    ready = false,
    wait = false;
  const eye = new THREE.Vector3(),
    cube = new THREE.CubeCamera(0.35, 70, back);
  cube.coordinateSystem = renderer.coordinateSystem;
  cube.updateCoordinateSystem();
  const uniforms = {
    streetCube: { value: front.texture },
    streetEye: { value: eye },
    streetWeight: { value: 0 },
  };
  const restored = new Map();
  function bind(m, coverage) {
    if (restored.has(m)) return;
    const compile = m.onBeforeCompile,
      key = m.customProgramCacheKey,
      id = key.call(m);
    m.customProgramCacheKey = () => id + '|s17-probe:' + coverage;
    m.onBeforeCompile = (shader, r) => {
      compile.call(m, shader, r);
      Object.assign(shader.uniforms, uniforms);
      shader.fragmentShader =
        `
        uniform samplerCube streetCube;
        uniform vec3 streetEye;
        uniform float streetWeight;
      ` +
        shader.fragmentShader.replace(
          '#include <opaque_fragment>',
          `
        float coverage17=streetWeight*${coverage}*(1.-smoothstep(17.,48.,length(vViewPosition)));
        if(coverage17>.001) {
          vec3 eye17=normalize(vViewPosition);
          vec3 ray17=reflect(-eye17,normal);
          mat3 basis17=mat3(transpose(viewMatrix));
          vec3 offset17=cameraPosition-streetEye-basis17*vViewPosition;
          vec3 worldRay17=basis17*ray17;
          float k17=dot(offset17,worldRay17);
          float r17=max(16.,length(offset17)+3.);
          float t17=sqrt(k17*k17+r17*r17-dot(offset17,offset17))-k17;
          vec3 local17=textureLod(streetCube,offset17+t17*worldRay17,.35+roughnessFactor*2.4).rgb;
          float grazing17=pow(1.-clamp(dot(eye17,normal),0.,1.),4.);
          outgoingLight=mix(outgoingLight,local17,coverage17*(.36+.49*grazing17));
        }
        #include <opaque_fragment>
      `
        );
    };
    m.needsUpdate = true;
    // Detaching a layer must also drop our reference to its material.
    function restore() {
      m.removeEventListener('dispose', restore);
      m.onBeforeCompile = compile;
      m.customProgramCacheKey = key;
      m.needsUpdate = true;
      restored.delete(m);
    }
    restored.set(m, restore);
    m.addEventListener('dispose', restore);
  }
  car?.mesh.traverse((node) => {
    if (node.material === carMaterials.glass) bind(node.material, '.62');
    else if (node.material?.isMeshPhysicalMaterial) bind(node.material, '.42');
  });

  const background = new THREE.Color(0xa9cce3);
  function capture() {
    const previous = renderer.getRenderTarget(),
      index = renderer.getActiveCubeFace();
    const mip = renderer.getActiveMipmapLevel(),
      shadows = renderer.shadowMap;
    const auto = shadows.autoUpdate,
      dirty = shadows.needsUpdate;
    const sky = scene.background,
      weight = uniforms.streetWeight.value;
    const hidden = [];
    try {
      for (const node of scene.children) {
        if (!node.visible || node.isLight || /\/(streets|buildings)$/.test(node.name)) continue;
        hidden.push(node);
        node.visible = false;
      }
      shadows.autoUpdate = shadows.needsUpdate = false;
      scene.background = background;
      uniforms.streetWeight.value = 0;
      back.texture.mipmapsAutoUpdate = face === 5;
      renderer.setRenderTarget(back, face);
      renderer.render(scene, cube.children[face]);
    } finally {
      renderer.setRenderTarget(previous, index, mip);
      back.texture.mipmapsAutoUpdate = true;
      shadows.autoUpdate = auto;
      shadows.needsUpdate = dirty;
      uniforms.streetWeight.value = weight;
      scene.background = sky;
      for (const node of hidden) node.visible = true;
    }
  }

  function reset() {
    ready = wait = false;
    face = 0;
    uniforms.streetWeight.value = 0;
  }
  return {
    style(group, { layer }) {
      if (layer !== 'buildings') return;
      group.traverseVisible((node) => {
        const m = node.material;
        if (m?.userData.corridorGlass === 'facadeWin') bind(m, '.69*facadeWin');
      });
    },
    update(pressure = false) {
      if (
        (ready && eye.distanceToSquared(camera.position) > 28 ** 2) ||
        (face && cube.position.distanceToSquared(camera.position) > 28 ** 2)
      )
        reset();
      if (!face && ready && eye.distanceToSquared(camera.position) < (pressure ? 12 : 8) ** 2) return;
      if (pressure && wait) {
        wait = false;
        return;
      }
      if (!face) {
        cube.position.copy(camera.position);
        cube.updateMatrixWorld();
      }
      measure('reflections', capture);
      wait = pressure;
      if (++face < 6) return;
      [front, back] = [back, front];
      uniforms.streetCube.value = front.texture;
      eye.copy(cube.position);
      uniforms.streetWeight.value = 1;
      face = 0;
      ready = true;
    },
    reset,
    dispose() {
      for (const restore of restored.values()) restore();
      front.dispose();
      back.dispose();
    },
  };
}

export async function effects17({
  renderer,
  scene,
  camera,
  atmosphere,
  car,
  measure = (_, fn) => fn(),
  params = new URLSearchParams(globalThis.location?.search),
}) {
  const flags = effectFlags(params);
  const composer = new EffectComposer(renderer);
  const probe = flags.probe ? corridorProbe({ scene, camera, renderer, car, measure }) : null;
  function add(name, pass) {
    const render = pass.render.bind(pass);
    pass.render = (...args) => measure(name, () => render(...args));
    composer.addPass(pass);
    return pass;
  }
  add('color', new RenderPass(scene, camera));
  let ao, light, grade;
  if (flags.ao) {
    ao = add(
      'ao',
      new SceneGTAOPass(
        scene,
        camera,
        1,
        1,
        undefined,
        { radius: 1.35, distanceExponent: 1.8, thickness: 0.55, scale: 1.05, samples: 32 },
        { samples: 24, radius: 5, rings: 3 }
      )
    );
    ao.blendIntensity = 0.78;
    light = urbanLight(
      camera,
      ao,
      new URLSearchParams({
        ssr: Number(flags.ssr),
        ssgi: Number(flags.bounce),
        taa: Number(flags.taa),
      }),
      true
    );
    if (flags.bounce || flags.ssr) add('light', light.hdr);
  }
  // Bloom in the game is enabled only at night. This comparison is at noon.
  add('output', new OutputPass());
  if (flags.grade) grade = add('grade', gradeDay(atmosphere.sunDir, atmosphere.climate.sun));
  for (const pass of light?.passes ?? []) add('aa', pass);
  if (flags.aa)
    add(
      'aa',
      daylightDetail(
        compactSMAA(new SMAAPass(), true),
        { value: 0 },
        { stableLines: true, detail: flags.detail }
      )
    );

  function reset() {
    light?.reset();
    probe?.reset();
  }
  return {
    flags,
    reset,
    style(group, task) {
      probe?.style(group, task);
    },
    render(dt, pressure = false) {
      camera.updateMatrixWorld();
      ao?.setPressure(pressure, dt);
      light?.begin(atmosphere);
      composer.render(dt);
      light?.end();
      // Capture after the main pass, once shadow maps and transforms are valid.
      probe?.update(pressure);
    },
    setPixelRatio(ratio) {
      composer.setPixelRatio(ratio);
    },
    resize(width, height, ratio = renderer.getPixelRatio()) {
      composer.setPixelRatio(ratio);
      composer.setSize(width, height);
      light?.reset();
    },
    dispose() {
      probe?.dispose();
      grade?.uniforms.uFilm.value.dispose();
      for (const pass of composer.passes) pass.dispose();
      // Three r187's GTAOPass.dispose omits these two materials.
      ao?.gtaoMaterial.dispose();
      ao?.blendMaterial.dispose();
      if (light && !composer.passes.includes(light.hdr)) light.hdr.dispose();
      composer.dispose();
    },
  };
}
