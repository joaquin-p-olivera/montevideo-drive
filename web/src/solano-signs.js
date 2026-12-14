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
    if (text === 'TaTa express' || text === 'TaTa') {
      const combo = text === 'TaTa express';
      const x = combo ? 383 : 512;
      if (combo) {
        ctx.fillStyle = '#ed1727';
        ctx.fillRect(301,y+5,159,118);
        ctx.fillStyle = ink;
        ctx.font = 'bold italic 63px sans-serif';
        ctx.fillText('express',588,y+81,231);
      }
      ctx.font = '900 italic 76px sans-serif';
      ctx.fillText('TaTa',x,y+92,combo ? 132 : 197);
      ctx.fillRect(x-(combo ? 61 : 85),y+35,combo ? 127 : 175,7);
    } else if (text === 'farmashop') {
      ctx.fillStyle = '#ffda28';
      ctx.fillRect(278,y+21,35,86);
      ctx.fillRect(253,y+46,85,35);
      ctx.fillStyle = background;
      ctx.fillRect(289,y+47,12,34);
      ctx.fillRect(278,y+58,34,12);
      ctx.fillStyle = ink;
      ctx.font = 'bold 73px sans-serif';
      ctx.fillText(text,564,y+85,412);
    } else if (text === 'Grido g') {
      ctx.font = 'bold italic 90px sans-serif';
      ctx.fillText('g',512,y+81);
      ctx.fillStyle = '#fd4645';
      ctx.fillRect(481,y+86,11,11);
    } else if (text === 'Grido') {
      ctx.font = '900 italic 96px sans-serif';
      ctx.fillText(text,512,y+96,302);
      ctx.fillStyle = '#fa453c';
      ctx.fillRect(379,y+99,41,8);
    } else if (text.startsWith('24 ')) {
      if (text === '24 horas') {
        ctx.beginPath();
        ctx.arc(512,y+64,48,0,2*Math.PI);
        ctx.fill();
        ctx.fillStyle = '#fff';
      }
      ctx.font = 'bold 53px sans-serif';
      ctx.fillText('24',512,y+71,69);
      ctx.font = 'bold 14px sans-serif';
      ctx.fillText(text.slice(3).toUpperCase(),512,y+90,62);
    } else if (text === 'Las Brisas') {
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
    } else {
      if (text === 'Bocatti') ctx.font = 'bold italic 83px sans-serif';
      if (text === 'ACTITUD') ctx.font = '70px serif';
      if (text === 'OLAPLEX') ctx.font = '52px sans-serif';
      ctx.fillText(text,512,y+88,950);
    }
    const plane = text === 'Grido g' ? new THREE.CircleGeometry(width/2,32) : new THREE.PlaneGeometry(width,height);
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
