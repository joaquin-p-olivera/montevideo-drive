// Small fittings for existing openings only. Anchor to the builder's local
// baseline, with positive depth facing the street regardless of block side.
import * as THREE from 'three';
import { SHUTTER, TIMBER } from './exterior.js';

function foldedLath() {
  const g=new THREE.BufferGeometry(), xyz=[], colors=[];
  // Lower return, rolled face and hooked upper edge of one 67 mm course.
  const section=[[0,.001,.38],[.08,.011,.71],[.17,.014,1],[.84,.008,.88],[1,.001,.44]];
  for(let i=1;i<section.length;i++) for(const [x,j] of [[-.5,0],[.5,0],[.5,1],[-.5,0],[.5,1],[-.5,1]]) {
    const [y,z,c]=section[i-1+j];
    xyz.push(x,y-.5,z);
    colors.push(c,c,c);
  }
  g.setAttribute('position',new THREE.Float32BufferAttribute(xyz,3));
  g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  g.computeVertexNormals();
  return g;
}

export class Joinery {
  frames=[];
  laths=[];

  // The length axis can slope with the ground, but uprights stay vertical.
  baseline(x,y,z,dx,dy,side,slope=0) {
    this.pose=new THREE.Matrix4().set(
      dx,0,-side*dy,x,
      slope,1,0,z,
      -dy,0,-side*dx,-y,
      0,0,0,1);
  }

  piece(u,bottom,depth,w,h,d,color,batch=this.frames) {
    if(w<=0 || h<=0) return;
    // Changing street side reverses the local basis. Reverse the symmetric
    // width too, keeping the outward face and positive instance determinant.
    const width=this.pose.determinant()<0 ? -w : w;
    const local=new THREE.Matrix4().makeScale(width,h,d).setPosition(u,bottom+h*.5,depth);
    batch.push([local.premultiply(this.pose),color]);
  }

  front(u,bottom,face,w,h,color,finish) {
    if(finish===SHUTTER && w>.35 && h>.12) {
      const n=Math.max(2,Math.round(15*h)), pitch=h/n;
      for(let j=0;j<n;j++) this.piece(u,bottom+j*pitch,face,w-.014,pitch,1,color,this.laths);
      this.piece(u,bottom,face+.009,w,.033,.026,0x343638);
      for(const s of [-1,1]) this.piece(u+s*(w/2-.013),bottom,face+.008,.026,h,.036,0x565553);
    }
    if(finish===TIMBER && w>.69 && w<1.3 && h>1.7) {
      for(const s of [-1,1]) this.piece(u+s*(w/2-.044),bottom,face+.008,.088,h,.021,color);
      for(const level of [0,.38,.96]) this.piece(u,bottom+level*(h-.08),face+.008,w-.176,.08,.021,color);
    }
  }

  fence(w,bottom,top,gate=false) {
    const sections=gate ? (w>2?2:1) : Math.ceil(w/2.6);
    for(let i=0;i<=sections;i++) {
      const u=.027+(w-.054)*i/sections;
      this.piece(u,bottom,0,.054,top-bottom,.067,0x343536);
    }
    for(const h of [bottom,top-.046]) this.piece(w/2,h,0,w,.046,.052,0x303237);
    if(gate) {
      this.piece(w/sections-.087,bottom+.86,0,.12,.18,.051,0x43474a);
      this.piece(w/sections-.12,bottom+.961,.046,.11,.021,.04,0x8b8984);
    }
  }

  meshes() {
    const out=[];
    for(const batch of [this.frames,this.laths]) {
      if(!batch.length) continue;
      const slat=batch===this.laths;
      const geo=slat ? foldedLath() : new THREE.BoxGeometry();
      const mat=new THREE.MeshStandardMaterial({vertexColors:slat,roughness:slat?.57:.5,metalness:slat?.25:.16});
      const mesh=new THREE.InstancedMesh(geo,mat,batch.length);
      mesh.name=slat?'Rolled shutter profiles':'Entrance trim';
      mesh.userData.instanceLOD={near:true,distance:slat?23:48};
      // The original gate/shutter already casts its complete silhouette.
      mesh.receiveShadow=true;
      batch.forEach(([m,c],i)=>{ mesh.setMatrixAt(i,m); mesh.setColorAt(i,new THREE.Color(c)); });
      out.push(mesh);
    }
    return out;
  }
}
