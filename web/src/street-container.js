import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// The surveyed origins and headings stay on the original instanced mesh.
// Colours are linear, including the darker folds in the galvanized sheet.
export function containerGeometry(near = true) {
  const parts = [];
  const steel = [.23,.24,.255], iron = [.068,.072,.079], rubber = [.021,.023,.025];
  const enamel = [.73,.72,.63], red = [.62,.025,.017];
  function add(geometry, rgb) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    g.deleteAttribute('uv');
    const color = new Float32Array(g.attributes.position.count * 3);
    for (let i=0; i<color.length; i+=3) color.set(rgb,i);
    g.setAttribute('color', new THREE.BufferAttribute(color,3));
    parts.push(g);
  }
  const box = (x,y,z,w,h,d,c) => add(new THREE.BoxGeometry(w,h,d).translate(x,y,z), c);
  box(0,.68,0,1.78,1.02,1.13,steel);
  box(0,near ? .155 : .10,0,1.84,near ? .09 : .20,1.18,iron);
  box(0,1.175,0,1.85,.07,1.19,iron);
  // Axis along X, arc above the lip. The end caps close both ends.
  function lid(x,length,r,band,c) {
    add(new THREE.CylinderGeometry(r,r,length,near ? 16 : 8,1,band,-Math.PI/2,Math.PI)
      .rotateZ(Math.PI/2).rotateX(-Math.PI/2).scale(1,.45,1).translate(x,1.21,0),c);
  }
  lid(0,1.81,.59,false,[.32,.33,.35]);
  for (const side of [-1,1]) {
    if (!near) {
      for (const dir of [-1,1]) box(dir*.84,.79,side*.53,.134,.777,.132,[.48,.17,.14]);
      continue;
    }
    lid(.69*side,.034,.605,true,steel);
    box(.90*side,.57,0,.036,.73,.115,iron);
    add(new THREE.CylinderGeometry(.104,.104,.054,10).rotateZ(Math.PI/2)
      .translate(.913*side,1.14,0),steel);
    for (const z of [-.45,.45]) {
      add(new THREE.CylinderGeometry(.084,.084,.082,8).rotateX(Math.PI/2)
        .translate(.72*side,.084,z),rubber);
    }
    for (const y of [.32,.53,.74,.95]) {
      box(0,y,.574*side,1.62,.035,.03,[.175,.18,.19]);
      box(.893*side,y,0,.024,.035,1.01,[.175,.18,.19]);
    }
    box(0,.27,.606*side,.84,.039,.068,iron);
    box(0,1.217,.588*side,1.81,.046,.035,steel);
    // Flat decals on both approaches. Shear each stripe within its guard.
    function decal(g,x,y,z,c,end=false) {
      add(g.rotateY((end ? Math.PI/2 : 0)+(side<0 ? Math.PI : 0))
        .translate(x,y,z), c);
    }
    for (const dir of [-1,1]) {
      box(dir*.84,.79,side*.53,.134,.777,.132,steel);
      for (let k=0; k<6; k++) {
        for (const end of [false,true]) {
          const stripe = new THREE.PlaneGeometry(.116,.103);
          stripe.applyMatrix4(new THREE.Matrix4().makeShear(.68*dir*side,0,0,0,0,0));
          decal(stripe,end ? .91*side : .84*dir,.53+k*.102,end ? .53*dir : .60*side,k%2?red:enamel,end);
        }
      }
    }
    decal(new THREE.PlaneGeometry(.37,.36),.43*side,.87,.594*side,enamel);
    decal(new THREE.RingGeometry(.127,.153,20),.43*side,.87,.597*side,red);
    decal(new THREE.PlaneGeometry(.027,.163),.385*side,.87,.598*side,rubber);
    for (const y of [.80,.87,.94]) decal(new THREE.PlaneGeometry(.10,.024),.43*side,y,.598*side,rubber);
    decal(new THREE.PlaneGeometry(.028,.28).rotateZ(.76),.43*side,.87,.601*side,red);
  }
  return mergeGeometries(parts);
}
