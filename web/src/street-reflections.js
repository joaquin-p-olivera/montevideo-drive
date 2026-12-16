import * as THREE from 'three';
import { bakedSky } from './baked-sky.js';
import { streetIrradiance } from './street-irradiance.js';
import { skyObstruction, lightBlock } from './block-light.js';

// The city roof/wall streams are non-indexed. Share the vertex data with
// the main scene but submit only nearby triangles for the six cube faces.
function localSurface(source) {
  const geometry = new THREE.BufferGeometry();
  for (const [key,attribute] of Object.entries(source.attributes)) geometry.setAttribute(key,attribute);
  const p = source.attributes.position.array;
  const active=source.index?.array;
  const indices = new THREE.BufferAttribute(new Uint32Array(p.length/3),1).setUsage(THREE.DynamicDrawUsage);
  geometry.setIndex(indices);
  function select({x,z}) {
    let n=0;
    for (let j=0; j<(active?.length ?? p.length/3); j+=3) {
      const i=3*(active ? active[j] : j);
      if (Math.min(p[i],p[i+3],p[i+6])>x+90 || Math.max(p[i],p[i+3],p[i+6])<x-90 ||
          Math.min(p[i+2],p[i+5],p[i+8])>z+90 || Math.max(p[i+2],p[i+5],p[i+8])<z-90) continue;
      const a=i/3;
      indices.array[n++]=a;
      indices.array[n++]=a+1;
      indices.array[n++]=a+2;
    }
    geometry.setDrawRange(0,n);
    indices.clearUpdateRanges();
    if (n) indices.addUpdateRange(0,n);
    indices.needsUpdate=true;
  }
  return {geometry,select};
}

export function streetReflections(ground, atmosphere, night, streets, surveyed, cars, terrain, props = [], city) {
  const scene = new THREE.Scene();
  const sun = new THREE.DirectionalLight(), sky = new THREE.HemisphereLight();
  scene.add(sun,sky);
  // Reuse the visible sky shader in local reflections, without parenting
  // the driving camera's dome to this secondary scene.
  const dome=atmosphere.sky && new THREE.Mesh(atmosphere.sky.geometry,atmosphere.sky.material);
  if (dome) {
    dome.scale.setScalar(40);
    dome.frustumCulled=false;
    scene.add(dome);
  }
  const pavement = new THREE.Mesh(new THREE.PlaneGeometry(200,200),new THREE.MeshStandardMaterial({color:0x77746d,roughness:1}));
  pavement.rotation.x=-Math.PI/2;
  scene.add(pavement);
  const selectors = [];
  const target = () => new THREE.WebGLCubeRenderTarget(256,{
    generateMipmaps:true, minFilter:THREE.LinearMipmapLinearFilter,
  });
  let front=target(), back=target();
  const cube = new THREE.CubeCamera(.35,90,back);
  const irradiance=streetIrradiance(ground,props,city);
  const stored=bakedSky(city,true);
  const uniforms = {
    blockLight:{value:irradiance.map}, blockSun:{value:new THREE.Color()},
    blockInset:{value:stored?.86:1.4}, blockSky:{value:stored || skyObstruction(ground)}, blockSize:{value:new THREE.Vector2(ground.w,ground.h)},
    blockNight:night, blockReflection:{value:front.texture}, blockOrigin:{value:new THREE.Vector3()},
  };
  // Clone before installing the reflective shader. No mesh in this scene
  // samples the cube it is writing or depends on the driver's view culling.
  for (const source of [...streets,...surveyed]) {
    if (!source.isMesh) continue;
    const g=source.geometry;
    const wall=!!g.attributes.aInfo;
    const roof=source===streets[0];
    const pane=!!g.attributes.exposedGlass;
    const exterior=!!g.attributes.finishData;
    if (source.userData.makeProbe) {
      const copy=source.userData.makeProbe();
      const local=localSurface(copy.geometry);
      selectors.push(local.select);
      copy.geometry=local.geometry;
      scene.add(copy);
    }
    if (wall || roof || pane || exterior || source.name==='Solano signs') {
      const copy=source.clone();
      copy.material=source.material.clone();
      copy.material.onBeforeCompile=source.material.onBeforeCompile;
      if (wall || roof) {
        const local=localSurface(g);
        selectors.push(local.select);
        copy.geometry=local.geometry;
      } else if (source.isInstancedMesh) {
        // The instance culler reorders finishData and exposedGlass in-place.
        copy.geometry=g.clone();
      }
      scene.add(copy);
    }
    const terrace=source.name.startsWith('More Buceo ') || source.name==='Farmashop columns';
    if(source.userData.panel) lightBlock(source.material,uniforms,source.userData.panel);
    if (wall || pane || exterior || terrace || ['road','road_concrete','curb','sidewalk','markings'].includes(source.name))
      lightBlock(source.material,uniforms,wall ? 'wall' : pane ? 'window' : 'matte');
  }
  // Sample a short radius of the original tree inventory, independent
  // of the driving camera's frustum and near/far instance reordering.
  for (const mesh of props) {
    if (!['tree-crowns','tree-trunks'].includes(mesh.name) || mesh.userData.instanceLOD?.near!==false) continue;
    const transforms=mesh.instanceMatrix.array.slice();
    const colors=mesh.instanceColor?.array.slice();
    const copy=mesh.clone();
    copy.material=mesh.material.clone();
    copy.material.onBeforeCompile=mesh.material.onBeforeCompile;
    copy.frustumCulled=false;
    scene.add(copy);
    selectors.push(({x,z})=>{
      let n=0;
      for (let i=0;i<mesh.instanceMatrix.count;i++) {
        const start=i*16;
        if ((transforms[start+12]-x)**2+(transforms[start+14]-z)**2>42*42) continue;
        copy.instanceMatrix.array.set(transforms.subarray(start,start+16),n*16);
        if (colors) copy.instanceColor.array.set(colors.subarray(i*3,i*3+3),n*3);
        n++;
      }
      copy.count=n;
      copy.instanceMatrix.needsUpdate=true;
      if (colors) copy.instanceColor.needsUpdate=true;
    });
  }
  // Install once per shared near/far material, after copying the
  // vegetation for the reflection probe to prevent feedback.
  const seen = new Set();
  for (const mesh of props) {
    if (!['tree-trunks','tree-crowns','palm-trunks','palm-crowns'].includes(mesh.name)) continue;
    if (seen.has(mesh.material)) continue;
    seen.add(mesh.material);
    lightBlock(mesh.material,uniforms,mesh.name.endsWith('trunks') ? 'trunk' : 'leaves');
  }
  lightBlock(terrain.material,uniforms,'matte');
  lightBlock(cars.paint,uniforms,'paint');
  lightBlock(cars.glass,uniforms,'glass');
  lightBlock(cars.body,uniforms,'matte');

  const capturedAt = new THREE.Vector3();
  let face=0, ready=false, environment;
  return function refresh(renderer, camera, skyMap, fixedView) {
    // The sky environment changes on time/weather updates. Camera turns,
    // probe face swaps and teleports do not invalidate the solar field.
    if (!ready || environment!==skyMap) {
      irradiance.update(night.value>=.999 ? new THREE.Vector3(0,-1,0) : atmosphere.sunDir);
      uniforms.blockSun.value.copy(atmosphere.sun.color)
        .multiplyScalar((atmosphere.climate?.sun ?? 1)*(1-night.value));
    }
    const distance=capturedAt.distanceTo(camera.position);
    const reset=!ready || environment!==skyMap || distance>28 || (fixedView && distance>.01);
    if (!reset && !face && distance<8) return;
    if (!face || reset) {
      face=0;
      environment=skyMap;
      scene.environment=skyMap;
      scene.environmentIntensity=.15;
      scene.background=new THREE.Color(0x90abc0).lerp(new THREE.Color(0x10182a),night.value);
      sun.color.copy(atmosphere.sun.color);
      sun.position.copy(atmosphere.sunDir);
      sun.intensity=atmosphere.sun.intensity*.76;
      sky.color.copy(atmosphere.hemi.color);
      sky.groundColor.copy(atmosphere.hemi.groundColor);
      sky.intensity=atmosphere.hemi.intensity;
      capturedAt.copy(camera.position);
      cube.position.copy(camera.position);
      const base=ground.heightAt(camera.position.x,-camera.position.z);
      cube.position.y=Math.max(base+2.6,cube.position.y);
      if(dome) {
        dome.visible=atmosphere.sky.visible;
        dome.position.copy(cube.position);
      }
      pavement.position.set(cube.position.x,base,cube.position.z);
      for (const select of selectors) select(cube.position);
      cube.renderTarget=back;
      cube.updateMatrixWorld();
    }
    if (reset) {
      // First frame or teleport. Never expose incomplete or stale faces.
      cube.update(renderer,scene);
    } else {
      // While driving spread the work over six frames, then atomically swap.
      const old=renderer.getRenderTarget();
      const oldFace=renderer.getActiveCubeFace(), mip=renderer.getActiveMipmapLevel();
      back.texture.mipmapsAutoUpdate=face===5;
      renderer.setRenderTarget(back,face);
      renderer.render(scene,cube.children[face]);
      renderer.setRenderTarget(old,oldFace,mip);
      back.texture.mipmapsAutoUpdate=true;
      if (++face<6) return;
    }
    [front,back]=[back,front];
    uniforms.blockReflection.value=front.texture;
    uniforms.blockOrigin.value.copy(cube.position);
    ready=true;
    face=0;
  };
}
