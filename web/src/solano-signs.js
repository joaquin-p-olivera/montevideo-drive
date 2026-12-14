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
    // Only the centre `span` of the row is mapped onto the panel (square texels), so logos are
    // laid out inside [left, left + spanPx] and the text rows inside [y + 12, y + 116].
    const span = Math.min(1, width / height * (row-24) / canvas.width);
    const spanPx = span * canvas.width, left = 512 - spanPx/2, top = y + 12, h = row - 24;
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
      // Red square with the TaTa wordmark, black box with "express".
      const red = spanPx * .3;
      ctx.fillStyle = '#d0112b'; ctx.fillRect(left, top - 12, red, h + 24);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'italic 900 70px sans-serif'; ctx.fillText('TaTa', left + red/2, top + 78, red - 14);
      ctx.fillRect(left + 9, top + 26, red - 18, 6);
      ctx.font = 'italic bold 74px sans-serif'; ctx.fillText('express', left + red + (spanPx - red)/2, top + 74, spanPx - red - 20);
    } else if (text === 'TaTa') {
      ctx.font = 'italic 900 96px sans-serif';
      ctx.fillText('TaTa', 512, top + 86, spanPx - 10);
      const bar = Math.min(ctx.measureText('TaTa').width, spanPx - 10);
      ctx.fillRect(517 - bar/2, top + 15, bar, 7);
    } else if (text === '24 HS') {
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 13px sans-serif'; ctx.fillText('express', 512, top + 18);
      ctx.font = '900 58px sans-serif'; ctx.fillText('24', 506, top + 74);
      ctx.font = 'bold 15px sans-serif'; ctx.fillText('HS', 532, top + 94);
    } else if (text === '24 HORAS') {
      const cx = 512, cy = top + 60, r = 38;
      ctx.font = 'bold 12px sans-serif'; ctx.fillText('ABIERTO', cx, top + 14);
      ctx.fillStyle = '#f2c500'; ctx.beginPath(); ctx.arc(cx, cy, r + 4, 0, Math.PI*2); ctx.fill();
      ctx.fillStyle = '#2a3aa0'; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI*2); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 40px sans-serif'; ctx.fillText('24', cx, cy + 10);
      ctx.font = 'bold 9px sans-serif'; ctx.fillText('HORAS', cx, cy + 24);
    } else if (text === 'farmashop') {
      // Yellow rounded cross, then the lowercase name.
      const cx = left + 46, cy = top + h/2, arm = 15, len = 42;
      ctx.fillStyle = '#f2c500';
      ctx.beginPath(); ctx.roundRect(cx - arm, cy - len, arm*2, len*2, 9); ctx.fill();
      ctx.beginPath(); ctx.roundRect(cx - len, cy - arm, len*2, arm*2, 9); ctx.fill();
      ctx.fillStyle = background; ctx.fillRect(cx-6, cy-17, 12, 34); ctx.fillRect(cx-17, cy-6, 34, 12);
      ctx.fillStyle = '#ffffff'; ctx.textAlign = 'left';
      ctx.font = 'bold 76px sans-serif'; ctx.fillText('farmashop', left + 100, top + 76, spanPx - 110);
    } else if (text === 'Grido') {
      ctx.font = '900 italic 91px sans-serif';
      ctx.fillText(text,512,y+95,spanPx*.85);
      ctx.fillStyle = '#fa453c';
      ctx.fillRect(404,y+99,41,8);
    } else if (text === 'MURAL') {
      // Loose rendition of the Rivera mural: bands of orange, blue and green with dots and spirals.
      let seed = 7;
      const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      const x0 = left, W = spanPx, y0 = top - 12, H = row;
      const bands = ['#e8743b', '#f0a35a', '#3f7fd0', '#47b6a8', '#7a4fb4', '#e0457b', '#2f9e55'];
      bands.forEach((c, i) => {
        ctx.fillStyle = c; ctx.beginPath();
        ctx.moveTo(x0, y0 + H);
        for (let k = 0; k <= 24; k++) {
          const xx = x0 + W*k/24, wave = Math.sin(k*.9 + i*1.7)*10 + Math.sin(k*2.3 + i)*5;
          ctx.lineTo(xx, y0 + H*(.08 + i*.13) + wave);
        }
        ctx.lineTo(x0 + W, y0 + H); ctx.closePath(); ctx.fill();
      });
      for (let k = 0; k < 70; k++) {
        const r = 2 + rnd()*7;
        ctx.fillStyle = rnd() < .7 ? '#ffffff' : '#1d1d1f';
        ctx.beginPath(); ctx.arc(x0 + rnd()*W, y0 + rnd()*H, r, 0, Math.PI*2); ctx.fill();
      }
      ctx.strokeStyle = '#1d1d1f'; ctx.lineWidth = 2;
      for (let k = 0; k < 9; k++) {
        const cx = x0 + rnd()*W, cy = y0 + 20 + rnd()*(H-40);
        ctx.beginPath();
        for (let a = 0; a < 12; a += .3) ctx.lineTo(cx + Math.cos(a)*a*1.2, cy + Math.sin(a)*a*1.2);
        ctx.stroke();
      }
      ctx.fillStyle = '#1d1d1f'; ctx.font = 'italic bold 22px serif'; ctx.textAlign = 'left';
      ctx.fillText('Felices', x0 + W*.3, y0 + 40); ctx.font = 'italic 14px serif'; ctx.fillText('los que trabajan', x0 + W*.42, y0 + 34);
    } else {
      if (text === 'Bocatti' || text === 'express') ctx.font = 'bold italic 83px sans-serif';
      if (text === 'ACTITUD') ctx.font = '70px serif';
      if (text === 'OLAPLEX') ctx.font = '52px sans-serif';
      ctx.fillText(text,512,y+88,950);
    }
    const plane = new THREE.PlaneGeometry(width,height);
    const uv = plane.attributes.uv;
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
