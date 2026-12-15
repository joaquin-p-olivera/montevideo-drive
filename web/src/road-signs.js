// Observed roadside hardware, independent of default speed limits.
// All positions in the local east/north frame. Travel is the direction
// of approaching drivers, not the normal of the plate.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { toThree } from './world.js';

// Verdi approaching Solano from the west. Mapillary 125459289567060,
// 800777767538814 and 3756388364488034. Locations fitted to the IM curbs.
const verdi = {x:-44.47, y:110.27, travel:.586};
// Mapillary traffic_sign features, deduplicated and snapped to curbs.
// No default limit should spawn a sign on its own.
export const signPosts = [
  {x:-329.25,y:48.23,travel:.56,panels:[45]}, // Rivera 318513029678354, 1037857526768868
  {x:305.83,y:436.23,travel:-2.66,panels:[45]}, // Rivera 1752571002276312
  {x:359.84,y:63.1,travel:.02,panels:[60]}, // Rambla 1227150028910914, 469954838025425
  {x:-443.5,y:83.55,travel:-.87,panels:[60]}, // Batlle 29861354070194661
  {x:-450.35,y:130.61,travel:2.27,panels:[60]}, // Batlle 741632743174090, 1365087988459547
  {x:-42.51, y:107.31, travel:verdi.travel, panels:['bumpLeft','yield']},
  {x:-46.43, y:113.23, travel:verdi.travel, panels:['bumpRight']},
];

// Replace inferred stops only on the corresponding approach. Use the
// original post location and direction even when the detection is offset.
const yields = [
  [-418.31,103.8],   // Asamblea / Batlle, 913208988016834
  [-236.91,367.51],  // Ramos / Solano, 200985551859040
  [-213.16,376.91],  // Ramos / Solano, 1412010674280341
];

export function resolveSigns(furniture) {
  const posts = [...signPosts];
  const stops = furniture.stops.filter(({x,y,heading})=>{
    if (!yields.some(([u,v])=>Math.hypot(x-u,y-v)<2)) return true;
    posts.push({x,y,travel:heading,panels:['yield']});
    return false;
  });
  return {posts, furniture:{...furniture,stops}};
}

export function clearVerdiApproach([x,y]) {
  // A stationary export car straddles the speed hump.
  return Math.hypot(x-verdi.x,y-verdi.y)>3;
}

function paint(ctx, kind) {
  function polygon(points, color) {
    ctx.fillStyle=color;
    ctx.beginPath();
    for (const [x,y] of points) ctx.lineTo(x,y);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle='white';
  ctx.fillRect(0,0,256,256);
  if (typeof kind==='number') {
    for (const [radius,color] of [[126,'#c12221'],[102,'white']]) {
      ctx.fillStyle=color;
      ctx.beginPath();
      ctx.arc(128,128,radius,0,Math.PI*2);
      ctx.fill();
    }
    ctx.fillStyle='#141619';
    ctx.textAlign='center';
    ctx.font='bold 138px sans-serif';
    ctx.fillText(String(kind),128,177,176);
  } else if (kind==='yield') {
    polygon([[4,4],[252,4],[128,252]],'#ba2820');
    polygon([[36,25],[220,25],[128,207]],'white');
    ctx.textAlign='center';
    ctx.font='bold 27px sans-serif';
    ctx.fillStyle='#17191d';
    ctx.fillText('CEDA EL',128,67,124);
    ctx.fillText('PASO',128,98,92);
  } else {
    polygon([[128,2],[254,128],[128,254],[2,128]],'#222');
    polygon([[128,8],[248,128],[128,248],[8,128]],'#ffba07');
    ctx.fillStyle='#17191d';
    ctx.beginPath();
    ctx.moveTo(34,135); ctx.lineTo(34,119);
    ctx.bezierCurveTo(91,120,74,87,128,87);
    ctx.bezierCurveTo(182,87,165,120,222,119);
    ctx.lineTo(222,135); ctx.fill();
    ctx.save();
    if (kind==='bumpRight') { ctx.translate(256,0); ctx.scale(-1,1); }
    polygon([[169,145],[180,156],[142,194],[157,194],[157,207],[119,207],[119,169],[132,169],[132,182]],'#17191d');
    ctx.restore();
  }
}

export function buildRoadSigns(ground, posts) {
  const poles=[], faces=[], bumps=[];
  const kinds=[...new Set(posts.flatMap(post=>post.panels))];
  const canvas=document.createElement('canvas');
  canvas.width=256*kinds.length; canvas.height=256;
  const ctx=canvas.getContext('2d');
  for (const kind of kinds) {
    paint(ctx,kind);
    ctx.translate(256,0);
  }
  for (const {x,y,travel,panels} of posts) {
    const base=toThree(x,y,ground.heightAt(x,y));
    const height=2.12+.77*(panels.length-1);
    poles.push(new THREE.CylinderGeometry(.029,.034,height,10).translate(0,height/2,0).translate(...base.toArray()));
    panels.forEach((kind,i)=>{
      const yieldSign=kind==='yield';
      const speed=typeof kind==='number';
      const points=speed ? Array.from({length:32},(_,j)=>[.5+.5*Math.cos(j*Math.PI/16),.5+.5*Math.sin(j*Math.PI/16)]) :
        yieldSign ? [[0,1],[.5,0],[1,1]] : [[0,.5],[.5,0],[1,.5],[.5,1]];
      const geo=new THREE.ShapeGeometry(new THREE.Shape(points.map(([x,y])=>new THREE.Vector2(x,y))));
      const uv=geo.attributes.uv;
      for (let k=0;k<uv.count;k++) uv.setX(k,(kinds.indexOf(kind)+uv.getX(k))/kinds.length);
      const size = speed ? .67 : .78;
      geo.translate(-.5,-.5,0).scale(yieldSign ? .84 : size, yieldSign ? .73 : size,1)
        .translate(0,2.12+i*.77,.046).rotateY(travel-Math.PI/2).translate(...base.toArray());
      faces.push(geo);
    });
  }
  // Visual only. Fit to the offset of the road triangles above the DTM
  // at Verdi (8 cm at the left curb, 3 cm at the right).
  for (let i=-7;i<=7;i++) {
    const x=verdi.x+i*.39*Math.sin(verdi.travel), y=verdi.y-i*.39*Math.cos(verdi.travel);
    const seg=new THREE.CylinderGeometry(.16,.16,.38,10,1,false,0,Math.PI)
      .rotateZ(Math.PI/2).scale(1,.39,1).rotateY(verdi.travel-Math.PI/2)
      .translate(...toThree(x,y,ground.heightAt(x,y)+Math.min(.074,.058-.006*i)).toArray());
    const color=new THREE.Color(i%2 ? 0x282729 : 0xd89c29);
    const colors=new Float32Array(seg.attributes.position.count*3);
    for (let k=0;k<colors.length;k+=3) color.toArray(colors,k);
    seg.setAttribute('color',new THREE.BufferAttribute(colors,3));
    bumps.push(seg);
  }
  const map=new THREE.CanvasTexture(canvas);
  map.colorSpace=THREE.SRGBColorSpace;
  const faceMaterial=new THREE.MeshStandardMaterial({map,side:THREE.DoubleSide});
  faceMaterial.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
      #include <map_fragment>
      if (!gl_FrontFacing) diffuseColor=vec4(.31,.33,.34,1.);
    `);
  };
  return [[poles,{color:0x95999a}],[faces,faceMaterial],[bumps,{vertexColors:true}]].map(([parts,mat],i)=>{
    const mesh=new THREE.Mesh(mergeGeometries(parts),mat.isMaterial?mat:new THREE.MeshStandardMaterial(mat));
    mesh.name=['sign-posts','road-signs','verdi-bump'][i];
    mesh.castShadow=mesh.receiveShadow=true;
    return mesh;
  });
}
