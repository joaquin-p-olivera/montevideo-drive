import {coastalCover} from './coastal-cover.js';
import * as THREE from 'three';
import {canopyTime} from './canopy.js';

// The same yard strips that the terrain shader paints on Rambla de Chile.
// In this strip the concrete driveway bands override aerial colour.
export function gardenAt(x,y) {
  const dx=x+33.72234,dy=y-116.12997;
  const t=dx*.80540968+dy*.59271852;
  const depth=-dx*.59271852+dy*.80540968+.097*t+188.3;
  if(t<65 || t>125 || depth<0 || depth>13.5) return null;
  const lot=t+.09*depth;
  return depth>.4 && depth<12.9 && [[65.5,72.3],[75.6,80.3],[92.1,94.8],[96.8,102.7],[115.8,121.6]]
    .some(([a,b])=>lot>a+.18 && lot<b-.18);
}

// Sample the same triangle as buildTerrain. Never scatter over a roof,
// a paved cell or the lowered boundary of a road. At the mapped garden
// edge, interpolate the actual lowered triangle rather than leaving a gap.
export function grassHeight(ground,x,y) {
  const {w,h,cell,nx,ny,height,flags,roofTop}=ground;
  const u=(x+w/2)/cell-.5, v=(h/2-y)/cell-.5;
  const i=Math.floor(u),j=Math.floor(v);
  if(i<0 || i>=nx-1 || j<0 || j>=ny-1) return null;
  const k=j*nx+i;
  const garden=gardenAt(x,y);
  if(garden===false || (flags[k+Math.round(v-j)*nx+Math.round(u-i)]&12)) return null;
  for(const n of [k,k+1,k+nx,k+nx+1])
    if((!garden && (flags[n]&13)) || roofTop[n] || height[n]<1) return null;
  const z=n=>height[n]-((flags[n]&1)?ground.sink:0);
  const a=u-i,b=v-j;
  return a+b<=1 ? z(k)*(1-a-b)+a*z(k+1)+b*z(k+nx) :
    z(k+nx+1)*(a+b-1)+(1-a)*z(k+nx)+(1-b)*z(k+1);
}

// Short grass at the foot of the inventoried Washingtonias, where
// Mapillary 2251111972358992 shows broken edges in the paved strip.
export function palmTufts(ground,palms) {
  const tufts=[];
  for(const [x,y,,,kind] of palms) {
    if(kind!==0 || x<174 || x>245 || Math.abs(y-.61*x+89)>3) continue;
    for(let j=0;j<21;j++) {
      const angle=j*2.4+x;
      const r=.34+.22*(1+Math.sin(y+12.1*j));
      const u=x+r*Math.cos(angle),v=y+r*Math.sin(angle);
      if(ground.roadAt(u,v)!==undefined) continue;
      tufts.push([u,v,ground.heightAt(u,v),angle,.54+.48*Math.cos(j*.71+x)**2]);
    }
  }
  return tufts;
}

export function vergeGrass(ground,ortho,palms=[]) {
  const roots=palmTufts(ground,palms);
  const {w,h}=ground;
  const canvas=document.createElement('canvas');
  canvas.width=Math.ceil(w); canvas.height=Math.ceil(h);
  const ctx=canvas.getContext('2d');
  ctx.drawImage(ortho.image,0,0,canvas.width,canvas.height);
  const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data;
  function lawn(x,y){
    const mapped=gardenAt(x,y);
    if(mapped!==null) return mapped;
    const natural=coastalCover(x,y);
    if(natural!==null) return natural>.54;
    const k=4*(Math.floor(h/2-y)*canvas.width+Math.floor(x+w/2));
    const green=pixels[k+1];
    return green>58 && green>pixels[k]+9 && green>pixels[k+2]+12;
  }
  const pos=[],colors=[];
  for(let i=0;i<14;i++){
    const a=i*2.4,dx=Math.sin(a),dz=Math.cos(a), r=.035+.12*(i%5)/4;
    const x=dx*r,z=dz*r;
    pos.push(x-.012*dz,-.024,z+.012*dx,x+.012*dz,-.024,z-.012*dx,
      x+.056*dx,.06+.058*(i%7)/6,z+.056*dz);
    colors.push(.026,.049,.012, .035,.054,.022, .231,.298,.072);
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  g.computeVertexNormals();
  const material=new THREE.MeshStandardMaterial({side:THREE.DoubleSide,vertexColors:true,roughness:1});
  material.onBeforeCompile=shader=>{
    shader.uniforms.grassTime=canopyTime;
    shader.vertexShader='uniform float grassTime;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      vec3 root=instanceMatrix[3].xyz;
      float gust=sin(grassTime*2.2+dot(root.xz,vec2(.85,.48)));
      transformed.x+=max(0.,position.y)*gust*.23;
      transformed.y-=.17*smoothstep(13.,18.,distance(cameraPosition,root));
    `);
  };
  // Only the current patch lives on the GPU. Use a stable cell hash across
  // updates to prevent tufts moving when the camera crosses a tile edge.
  const mesh=new THREE.InstancedMesh(g,material,18000);
  mesh.name='verge-grass';
  mesh.count=0;
  mesh.frustumCulled=false;
  mesh.receiveShadow=true;
  mesh.userData.noAO=true;
  const m=new THREE.Matrix4();
  let lastX,lastY,lastHeight;
  function update(eye){
    const cx=Math.round(eye.x/3)*3, cy=Math.round(-eye.z/3)*3;
    const h=Math.round(eye.y/3)*3;
    if(cx===lastX && cy===lastY && h===lastHeight) return;
    lastHeight=h;
    lastX=cx; lastY=cy;
    let n=0;
    for(const [x,y,z,angle,size] of roots) {
      if((x-cx)**2+(y-cy)**2+(z-h)**2>22*22 || n>=mesh.instanceMatrix.count) continue;
      m.makeRotationY(angle);
      m.elements[5]=size;
      mesh.setMatrixAt(n++,m.setPosition(x,z,-y));
    }
    for(let j=cy-24;j<cy+24;j++) for(let i=cx-24;i<cx+24;i++){
      // Skip cells that have already faded below grade. A circular
      // working set also avoids truncating an entire side on large lawns.
      const flat=(i+.5-cx)**2+(j+.5-cy)**2;
      if(flat>21*21 || flat+(ground.heightAt(i+.5,j+.5)-h)**2>22*22) continue;
      const border=gardenAt(i+.5,j+.5)!==null;
      if(!border && (!lawn(i+.5,j+.5) || grassHeight(ground,i+.5,j+.5)===null)) continue;
      const dune=coastalCover(i+.5,j+.5)!==null;
      const density=border?6:dune?3:4;
      // Broad clumps and shorter grass in the sheltered strip.
      const scale=dune?.85+.24*Math.sin(i*.74+j*.46)*Math.sin(j*.91-i*.29):1;
      let seed=(Math.imul(i,73856093)^Math.imul(j,19349663))>>>0;
      const rnd=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
      for(let a=0;a<density;a++) for(let b=0;b<density;b++){
        const x=i+(a+rnd())/density, y=j+(b+rnd())/density;
        const height=grassHeight(ground,x,y);
        if(height===null || !lawn(x,y) || n>=mesh.instanceMatrix.count) continue;
        m.makeRotationY(6.28*rnd());
        m.elements[5]=(.65+.52*rnd())*scale;
        mesh.setMatrixAt(n++,m.setPosition(x,height,-y));
      }
    }
    mesh.count=n;
    mesh.instanceMatrix.clearUpdateRanges();
    if(n) {
      mesh.instanceMatrix.addUpdateRange(0,n*16);
      mesh.instanceMatrix.needsUpdate=true;
    }
  }
  return {mesh,update};
}
