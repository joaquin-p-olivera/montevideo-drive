import * as THREE from 'three';

// Short paired leaves on a woody shoot. Vertex colours darken towards
// the join with the clipped surface. No alpha blending or extra shadows.
function shoot() {
  const positions=[], colors=[];
  function triangle(a,b,c,col) {
    positions.push(...a,...b,...c);
    for (const shade of [.52,.85,1]) colors.push(...col.map(v=>v*shade));
  }
  triangle([-.005,0,0],[.005,0,0],[0,.14,0],[.12,.084,.031]);
  for(let i=0;i<8;i++){
    const phi=2.4*i, dx=Math.cos(phi), dz=Math.sin(phi);
    const h=.026+.014*i, r=.078-.004*i;
    const root=[0,h,0], tip=[dx*r,h+.032,dz*r];
    const edge=s=>[dx*r*.48-dz*s,h+.028, dz*r*.48+dx*s];
    const c=[.048+.007*i,.108+.012*i,.019+.002*i];
    triangle(root,edge(.021),tip,c);
    triangle(root,tip,edge(-.021),c);
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  g.computeVertexNormals();
  return g;
}

export function hedgeSprays(segments) {
  const matrices=[];
  for(const [a,b,za,zb,top,width] of segments){
    const dx=b[0]-a[0], dy=b[1]-a[1], len=Math.hypot(dx,dy);
    // Keep at least 10 cm at either end so leaves never bridge a gate.
    if(len<.22) continue;
    const count=Math.ceil(len/.135);
    for(let i=0;i<count;i++) {
      const t=(.1+(len-.2)*(i+.5)/count)/len;
      const x=a[0]+dx*t, y=a[1]+dy*t;
      const phase=x*37.7+y*19.6+i*1.31;
      const off=(width*.5-.095)*Math.sin(phase);
      // Alternating patches of clipped and new growth along each hedge.
      // Vary height independently to respect the gate and lateral margins.
      const growth=.5+.5*Math.sin(x*2.9-y*3.8+.45*Math.cos(phase));
      const size=.72+.15*growth+.12*Math.cos(phase*3);
      const m=new THREE.Matrix4().makeRotationY(phase).scale(new THREE.Vector3(size,.72+.58*growth,size));
      m.setPosition(x-dy*off/len,za+(zb-za)*t+top-.058+.019*Math.sin(phase*7),-y-dx*off/len);
      matrices.push(m);
    }
  }
  if (!matrices.length) return [];
  const mesh=new THREE.InstancedMesh(shoot(),new THREE.MeshStandardMaterial({
    vertexColors:true,side:THREE.DoubleSide,roughness:.92,
  }),matrices.length);
  mesh.name='hedge-sprays';
  mesh.userData.instanceLOD={near:true,distance:26};
  mesh.receiveShadow=true;
  matrices.forEach((m,i)=>mesh.setMatrixAt(i,m));
  return [mesh];
}
