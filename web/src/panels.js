// Optional desktop panels baked with tools/bake-panels.py. Never modify
// collision geometry. The original wall stays in place on any load failure.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { matchedElevations } from './solano.js';

export function validateCuts(city, details, panels, protectedIds) {
  const {wall_bld: ids, wall_pos: xyz, wall_front: front} = city.arrays;
  const walls = new Set(), doors = new Set();
  for (const panel of panels) {
    const {building, triangles, door, ends, cut} = panel;
    const fail = () => { throw Error('Stale facade anchor '+building); };
    if (protectedIds.has(building) || !triangles.length || cut.length!==4) fail();
    let bottom=Infinity;
    const tops=[-Infinity,-Infinity];
    for (const i of triangles) {
      if (walls.has(i) || i%3 || !front[i]) fail();
      walls.add(i);
      for (let j=i; j<i+3; j++) {
        const side=ends.findIndex(([x,y])=>x===xyz[3*j] && y===xyz[3*j+1]);
        if (ids[j]!==building || side<0) fail();
        const height=xyz[3*j+2];
        bottom=Math.min(bottom,height);
        tops[side]=Math.max(tops[side],height);
      }
    }
    if(bottom!==panel.bottom || Math.abs(Math.min(...tops)-cut[2][1])>.0001) fail();
    if (door!==null) {
      const pos=details.doors[door];
      if (!pos || doors.has(door) || !panel.entry) fail();
      const [ex,ey,ez]=panel.entry;
      if(Math.hypot(pos[0]-ex,pos[1]+ez,pos[2]-ey)>.36) fail();
      const [x,y,z]=cut[0], dx=cut[1][0]-x, dz=cut[1][2]-z;
      const u=((pos[0]-x)*dx+(-pos[1]-z)*dz)/(dx*dx+dz*dz);
      if(u<=0 || u>=1 || Math.hypot(pos[0]-x-u*dx,pos[1]+z+u*dz,pos[2]-y)>.36) fail();
      doors.add(door);
    }
  }
  return {walls,doors};
}

// Clip in elevation, keeping the exact roof contour above the rectangular cut.
export function capAbove(triangle, y) {
  const out=[];
  for (let i=0; i<3; i++) {
    const a=triangle[i], b=triangle[(i+1)%3];
    if (a.y>y) out.push(a);
    if ((a.y>y)!==(b.y>y)) out.push(a.clone().lerp(b,(y-a.y)/(b.y-a.y)));
  }
  return out;
}

function caps(city, panels) {
  const pos=[], colors=[], color=new THREE.Color();
  for (const {building,triangles,cut} of panels) {
    color.setRGB(...city.buildings[building].slice(6,9),THREE.SRGBColorSpace);
    for (const i of triangles) {
      const triangle=[0,1,2].map(j=>{
        const p=city.arrays.wall_pos,k=3*(i+j);
        return new THREE.Vector3(p[k],p[k+2],-p[k+1]);
      });
      const polygon=capAbove(triangle,cut[2][1]);
      for (let j=2;j<polygon.length;j++) for(const p of [polygon[0],polygon[j-1],polygon[j]]) {
        pos.push(p.x,p.y,p.z);
        colors.push(color.r,color.g,color.b);
      }
    }
  }
  if(!pos.length) return [];
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geometry.computeVertexNormals();
  const mesh=new THREE.Mesh(geometry,new THREE.MeshStandardMaterial({vertexColors:true,side:THREE.DoubleSide}));
  mesh.name='Roof returns';
  mesh.castShadow=mesh.receiveShadow=true;
  return [mesh];
}

function setupMaterial(mesh,night) {
  const m=mesh.material, glass=m.name==='glass';
  mesh.name='PBR '+m.name;
  mesh.castShadow=mesh.receiveShadow=true;
  mesh.userData.panel=glass ? 'window' : 'matte';
  m.map.anisotropy=4;
  const concrete=m.name==='concrete';
  if(concrete) m.normalScale.multiplyScalar(.35);
  m.customProgramCacheKey=()=> 'baked-panel-'+m.name;
  m.onBeforeCompile=shader=>{
    shader.uniforms.panelNight=night;
    shader.vertexShader=`attribute ${glass?'vec2':'float'} _sky; varying float skyAccess, warm;\n`+
      shader.vertexShader.replace('#include <begin_vertex>',`
        #include <begin_vertex>
        skyAccess=${glass?'_sky.x':'_sky'};
        warm=${glass?'_sky.y':'0.'};`);
    shader.fragmentShader='uniform float panelNight; varying float skyAccess, warm;\n'+
      shader.fragmentShader.replace('#include <map_fragment>',concrete ? `
        vec3 baseFinish=diffuseColor.rgb;
        #include <map_fragment>
        diffuseColor.rgb=mix(baseFinish,diffuseColor.rgb,.33);
      ` : '#include <map_fragment>').replace('#include <aomap_fragment>',`
        #include <aomap_fragment>
        reflectedLight.indirectDiffuse*=skyAccess;
        reflectedLight.indirectSpecular*=mix(1.,skyAccess,.58);
        ${glass ? `
          float grazing=1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.);
          reflectedLight.indirectSpecular*=.88+.55*grazing;
          totalEmissiveRadiance+=panelNight*vec3(.29,.197,.11)*warm*skyAccess;
        ` : ''}`);
  };
}

// Keep both LODs in one vertex stream. Change only indices at crossings,
// with a 14 m hysteresis band to prevent repeated swaps near the threshold.
export function panelLevels(panels, meshes, limit) {
  const groups=meshes.map(mesh=>{
    const index=mesh.geometry.index;
    index.setUsage(THREE.DynamicDrawUsage);
    return {mesh,index,all:index.array.slice(),bounds:new THREE.Box3()};
  });
  for (const p of panels) {
    p.center=new THREE.Vector3().fromArray(p.cut[0]).lerp(new THREE.Vector3().fromArray(p.cut[2]),.5);
    // Include the projecting slab, cornice and the skirt below grade.
    p.bounds=new THREE.Box3().setFromPoints(p.cut.map(a=>new THREE.Vector3().fromArray(a))).expandByScalar(2);
    for (const range of [...p.near,...p.far]) {
      const group=groups[range.primitive];
      const start=3*range.firstTriangle, end=start+3*range.count;
      if (!group || start<0 || end>group.all.length || !range.count) throw Error('Invalid facade range');
      range.indices=group.all.subarray(start,end);
    }
  }
  return position=>{
    let changed=false;
    for(const panel of panels) {
      const near=panel.center.distanceToSquared(position)<(limit+(panel.active==='near'?14:0))**2;
      const level=near?'near':'far';
      if (panel.active!==level) { panel.active=level; changed=true; }
    }
    if(!changed) return;
    for(const group of groups) {
      group.count=0;
      group.bounds.makeEmpty();
    }
    for(const p of panels) for (const range of p[p.active]) {
      const g=groups[range.primitive];
      g.bounds.union(p.bounds);
      g.index.array.set(range.indices,g.count);
      g.count+=range.indices.length;
    }
    for (const {index,mesh,count,bounds} of groups) {
      mesh.geometry.boundingSphere=bounds.getBoundingSphere(mesh.geometry.boundingSphere || new THREE.Sphere());
      mesh.visible=count>0;
      mesh.geometry.setDrawRange(0,count);
      index.clearUpdateRanges();
      if(count) index.addUpdateRange(0,count);
      index.needsUpdate=true;
    }
  };
}

// The low-resolution street probe needs a closed silhouette, not fittings
// or normal maps. Combine the far stream once into a single tinted surface.
function probeSurface(panels,meshes) {
  const positions=[], colors=[];
  const color=new THREE.Color();
  for(const p of panels) for(const r of p.far) {
    const {geometry,material}=meshes[r.primitive];
    const {position,color:tint}=geometry.attributes;
    for(const i of r.indices) {
      positions.push(position.getX(i),position.getY(i),position.getZ(i));
      color.copy(material.color);
      if(tint) color.multiply(new THREE.Color().fromBufferAttribute(tint,i));
      colors.push(color.r,color.g,color.b);
    }
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  return new THREE.Mesh(g,new THREE.MeshStandardMaterial({vertexColors:true,side:THREE.DoubleSide}));
}

export async function fetchPanels(url) {
  try {
    const response=await fetch(url);
    if(!response.ok) throw Error('Facade HTTP '+response.status);
    const bytes=await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    return await new GLTFLoader().parseAsync(bytes,'');
  } catch(error) {
    console.warn('Using original Buceo walls',error);
    return null;
  }
}

export function loadPanels(gltf, city, details, night, ultra) {
  if (!gltf) return null;
  try {
    const panels=gltf.parser.json.extras.panels;
    const manual=new Set(matchedElevations(city).rows.map(row=>row[0]));
    manual.add(1008);
    const {walls,doors}=validateCuts(city,details,panels,manual);
    const primitives=[];
    gltf.scene.traverse(mesh=>{
      if (!mesh.isMesh) return;
      if (!mesh.geometry.attributes._sky || !mesh.material.normalMap) throw Error('Incomplete PBR model');
      setupMaterial(mesh,night);
      primitives[gltf.parser.associations.get(mesh).primitives]=mesh;
    });
    const update=panelLevels(panels,primitives,ultra?84:56);
    const meshes=[...primitives,...caps(city,panels)];
    if(ultra) primitives[0].userData.makeProbe=()=>probeSurface(panels,primitives);
    const panelDoors=new Set([...doors].map(i=>details.doors[i]));
    return {walls,meshes,panels,update,details:{...details,panelDoors}};
  } catch(error) {
    console.warn('Using original Buceo walls',error);
    return null;
  }
}
