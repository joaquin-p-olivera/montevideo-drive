// Street lettering redrawn from observations, with a gutter between panels.
// One shared texture and draw call for all the businesses.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export function shopSigns(panels, night) {
  const canvas = document.createElement('canvas');
  const row = 128;
  canvas.width = 1024;
  canvas.height = row * panels.length;
  const ctx = canvas.getContext('2d');
  const planes = panels.map(({text, ink, background, width, height, angle, position}, index) => {
    const y = index*row;
    ctx.fillStyle = background;
    ctx.fillRect(0,y,1024,row);
    ctx.textAlign = 'center';
    ctx.fillStyle = ink;
    ctx.font = 'bold 78px sans-serif';
    if (text === 'Las Brisas') {
      ctx.font = 'bold italic 86px serif';
      ctx.fillText(text,512,y+91);
      ctx.font = 'bold 25px serif';
      ctx.fillText('PANADERÍA',155,y+58); ctx.fillText('TRADICIONAL',155,y+85);
      ctx.fillText('AUTÉNTICO',860,y+58); ctx.fillText('ARTESANO',860,y+85);
    } else if (text === 'HURACÁN') {
      ctx.font = 'bold 30px sans-serif';
      ctx.fillText('CARNICERÍA',512,y+44);
      ctx.font = '900 59px sans-serif';
      ctx.fillText(text,512,y+99);
    } else if (text === 'TaTa express') {
      ctx.font = '900 86px sans-serif';
      ctx.fillText('TaTa',400,y+92);
      ctx.font = 'bold italic 54px sans-serif';
      ctx.fillText('express',640,y+92);
    } else {
      if (text === 'Bocatti' || text === 'express' || text === 'Grido') ctx.font = 'bold italic 83px sans-serif';
      if (text === 'TaTa') ctx.font = '900 84px sans-serif';
      if (text === 'Farmashop') ctx.font = 'bold 70px sans-serif';
      if (text === 'ACTITUD') ctx.font = '70px serif';
      if (text === 'OLAPLEX') ctx.font = '52px sans-serif';
      ctx.fillText(text,512,y+88,950);
    }
    const plane = new THREE.PlaneGeometry(width,height);
    const uv = plane.attributes.uv;
    // Keep approximately square texels independent of the wall aspect ratio.
    const span = Math.min(1, width / height * (row-24) / canvas.width);
    for (let i=0; i<uv.count; i++) {
      uv.setXY(i,.5+(uv.getX(i)-.5)*span,1-(y+12+(1-uv.getY(i))*(row-24))/canvas.height);
    }
    plane.rotateY(angle);
    plane.translate(...position);
    return plane;
  });
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;
  const mesh = new THREE.Mesh(mergeGeometries(planes), new THREE.MeshStandardMaterial({map}));
  mesh.material.onBeforeCompile = shader => {
    shader.uniforms.shopNight = night;
    shader.fragmentShader = 'uniform float shopNight;\n' + shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * shopNight * .58;');
  };
  mesh.name = 'Solano signs';
  mesh.userData.labels = panels.map(p => p.text);
  return mesh;
}
