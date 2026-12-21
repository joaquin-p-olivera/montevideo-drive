// Street lettering redrawn from observations, with a gutter between panels.
// One shared texture and draw call for all the businesses.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Lettering traced by eye from the oblique 2026 view, in the shared atlas.
// Explicit curves keep the script legible without platform-specific fonts.
function bakeryLettering(ctx, y) {
  ctx.save();
  ctx.translate(512, y);
  ctx.font = '600 26px serif';
  ctx.fillText('PANADERIA', -353, 58);
  ctx.fillText('TRADICIONAL', -353, 87);
  ctx.fillText('AUTENTICO', 353, 58);
  ctx.fillText('ARTESANO', 353, 87);
  ctx.strokeStyle = ctx.fillStyle;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const x of [-213, 213]) {
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x - 8, 99);
    ctx.lineTo(x + 6, 29);
    for (let i = 0; i < 5; i++) {
      ctx.moveTo(x + 4 - i * 2, 45 + i * 8);
      ctx.lineTo(x - 3 - i * 2, 34 + i * 8);
      ctx.moveTo(x + 4 - i * 2, 45 + i * 8);
      ctx.lineTo(x + 14 - i * 2, 36 + i * 8);
    }
    ctx.stroke();
  }
  ctx.translate(-185, 0);
  ctx.scale(1.06, 1);
  ctx.lineWidth = 6;
  // L, a, s
  const paths = [
    'M16 60 C-5 64 14 28 42 30 C66 31 38 68 5 87 C-3 91 1 78 18 81 S40 96 54 77',
    'M77 61 C62 46 39 91 59 87 Q69 85 79 60 Q59 108 98 62',
    'M96 64 Q106 47 105 59 C100 71 119 80 98 87 Q83 90 91 80 Q103 91 123 73',
    // B, r, i, s, a, s
    'M137 57 C111 44 170 16 191 35 Q203 50 171 57 C215 60 168 107 143 81 M167 35 L140 85',
    'M180 83 Q200 70 201 58 Q191 62 214 62 Q201 102 233 64',
    'M235 61 Q214 105 254 64 M241 44 L240 46',
    'M253 64 Q263 47 262 59 C257 71 276 80 255 87 Q240 90 248 80 Q260 91 280 73',
    'M303 61 C288 46 265 91 285 87 Q295 85 305 60 Q285 108 324 62',
    'M322 64 Q332 47 331 59 C326 71 345 80 324 87 Q309 90 317 80 Q329 91 350 73',
  ];
  for (const path of paths) ctx.stroke(new Path2D(path));
  ctx.restore();
}

// Draw the joined bar and sloping stems directly. A system bold italic
// font clips the two lowercase counters on the small projecting signs.
function tataLettering(ctx, cx, cy, width) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(width / 154, width / 154);
  ctx.transform(1, 0, -0.15, 1, 0, 0);
  ctx.fillRect(-72, -40, 144, 14);
  for (const x of [-72, 0]) {
    ctx.save();
    ctx.translate(x, 0);
    ctx.fillRect(14, -27, 15, 67);
    ctx.fill(
      new Path2D(
        'M70 -17 L70 40 L57 40 L57 36 Q51 42 43 41 Q30 40 31 22 L31 4 Q31 -17 48 -17 Q54 -17 57 -13 L57 -17 Z ' +
          'M56 1 Q56 -6 50 -5 Q44 -5 44 6 L44 22 Q44 30 50 29 Q56 29 56 21 Z'
      ),
      'evenodd'
    );
    ctx.restore();
  }
  ctx.restore();
}

export function shopSigns(panels, night) {
  const canvas = document.createElement('canvas');
  const row = 128;
  canvas.width = 1024;
  canvas.height = row * panels.length;
  const ctx = canvas.getContext('2d');
  const planes = panels.map(({ text, ink, background, width, height, angle, position }, index) => {
    const y = index * row;
    // Only the centre `span` of the row is mapped onto the panel (square texels), so logos are
    // laid out inside [left, left + spanPx] and the text rows inside [y + 12, y + 116].
    const span = Math.min(1, ((width / height) * (row - 24)) / canvas.width);
    const spanPx = span * canvas.width,
      left = 512 - spanPx / 2,
      top = y + 12,
      h = row - 24;
    ctx.fillStyle = background;
    ctx.fillRect(0, y, 1024, row);
    ctx.textAlign = 'center';
    ctx.fillStyle = ink;
    ctx.font = 'bold 78px sans-serif';
    if (text === 'damero') {
      const n = 2 * Math.round(width / height);
      for (let i = 0; i < n; i++)
        ctx.fillRect(left + (i * spanPx) / n, top + ((i % 2) * h) / 2, spanPx / n + 0.3, h / 2);
    } else if (text === 'CAFÉ RACE') {
      ctx.save();
      ctx.translate(512, top + h / 2);
      ctx.scale(spanPx / 240, h / 120);
      for (const [r, color] of [
        [119, '#201f1d'],
        [112, '#ba493a'],
        [108, '#211f1f'],
      ]) {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.ellipse(0, 0, r, r * 0.49, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = ink;
      ctx.font = 'bold italic 46px serif';
      ctx.fillText(text, 0, 15, 197);
      ctx.restore();
    } else if (text === 'Indian') {
      ctx.font = 'bold italic 92px serif';
      ctx.fillText(text, 512, y + 83, spanPx * 0.76);
      ctx.font = 'bold 18px serif';
      ctx.fillText('MOTORCYCLE', 512, y + 108, spanPx * 0.58);
    } else if (text === 'Carlotta') {
      ctx.beginPath();
      ctx.arc(512, y + 38, 19, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = background;
      ctx.font = 'bold italic 32px serif';
      ctx.fillText('C', 512, y + 49);
      ctx.fillStyle = ink;
      ctx.font = 'bold italic 54px serif';
      ctx.fillText(text, 512, y + 100, spanPx * 0.88);
      ctx.fillRect(512 - spanPx * 0.37, y + 104, spanPx * 0.74, 2);
    } else if (text === 'PuntoColor') {
      ctx.font = '600 65px sans-serif';
      ctx.fillText(text, 527, y + 87, 322);
      ctx.font = 'bold italic 43px sans-serif';
      for (const x of [143, 877]) ctx.fillText('inca', x, y + 81, 117);
      for (const [i, color] of ['#48a3c1', '#2476b0', '#e4484e'].entries()) {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(331 + i * 5, y + 43 + i * 20, 14, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (text === 'Las Brisas') {
      bakeryLettering(ctx, y);
    } else if (text === 'FIAMBRERÍA SAN PEDRO') {
      // April 2026, Mapillary 1494664585463237. Keep the four badge
      // silhouettes without guessing the small lettering or contact details.
      ctx.save();
      ctx.translate(512, y);
      ctx.scale(spanPx / 1024, 1);
      ctx.font = '900 40px sans-serif';
      ctx.fillText(text, 0, 74, 385);
      for (const side of [-1, 1]) {
        for (const outer of [false, true]) {
          ctx.save();
          ctx.translate(side * (outer ? 427 : 292), 64);
          ctx.scale(outer ? 0.72 : 1, 1);
          ctx.beginPath();
          ctx.roundRect(-67, -40, 134, 80, outer ? 34 : 16);
          ctx.clip();
          ctx.fillStyle = '#fffae6';
          ctx.fillRect(-67, -40, 134, 80);
          ctx.fillStyle = outer ? '#eeb835' : '#329653';
          ctx.fillRect(-60, -33, 120, 66);
          ctx.fillStyle = outer ? '#2387bc' : '#204792';
          ctx.beginPath();
          ctx.moveTo(-62, -19);
          ctx.bezierCurveTo(-28, -14, 24, -34, 62, -28);
          ctx.lineTo(62, 15);
          ctx.bezierCurveTo(18, 31, -32, 6, -62, 24);
          ctx.fill();
          ctx.restore();
        }
      }
      ctx.restore();
    } else if (text === 'ACTITUD') {
      // Mapillary 1861327531098149. The raised letters cover eight dark ribs.
      ctx.save();
      for (let i = 0; i < 8; i++) {
        const band = top + (i * h) / 8;
        ctx.fillStyle = '#505459';
        ctx.fillRect(left, band, spanPx, 3);
        ctx.fillStyle = '#131517';
        ctx.fillRect(left, band + 9, spanPx, 4);
      }
      ctx.translate(512, top + h * 0.82);
      ctx.scale(0.74, 1.22);
      ctx.fillStyle = ink;
      ctx.shadowColor = '#050609';
      ctx.shadowOffsetX = 4;
      ctx.shadowOffsetY = 3;
      ctx.font = '84px serif';
      ctx.fillText(text, 0, 0, spanPx * 0.7);
      ctx.restore();
    } else if (text === 'HURACÁN') {
      ctx.font = 'bold 27px sans-serif';
      ctx.fillText('CARNICERÍA', 512, y + 39);
      ctx.font = '900 54px sans-serif';
      ctx.fillText(text, 512, y + 85);
      // The contact strip is visible but the numbers are not legible.
      ctx.fillStyle = '#dbc568';
      ctx.beginPath();
      ctx.roundRect(512 - spanPx * 0.32, y + 91, spanPx * 0.64, 17, 8);
      ctx.fill();
    } else if (text === 'TaTa express') {
      // Red square with the TaTa wordmark, black box with "express".
      const red = spanPx * 0.3;
      ctx.fillStyle = '#d0112b';
      ctx.fillRect(left, top - 12, red, h + 24);
      ctx.fillStyle = '#ffffff';
      tataLettering(ctx, left + red / 2, top + h / 2, red * 0.82);
      ctx.font = 'italic bold 74px sans-serif';
      ctx.fillText('express', left + red + (spanPx - red) / 2, top + 74, spanPx - red - 20);
    } else if (text === 'TaTa') {
      tataLettering(ctx, 512, top + h / 2, Math.min(spanPx - 10, 166));
    } else if (text === '24 HS') {
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 13px sans-serif';
      ctx.fillText('express', 512, top + 18);
      ctx.font = '900 58px sans-serif';
      ctx.fillText('24', 506, top + 74);
      ctx.font = 'bold 15px sans-serif';
      ctx.fillText('HS', 532, top + 94);
    } else if (text === '24 HORAS') {
      const cx = 512,
        cy = top + 60,
        r = 38;
      ctx.font = 'bold 12px sans-serif';
      ctx.fillText('ABIERTO', cx, top + 14);
      ctx.fillStyle = '#f2c500';
      ctx.beginPath();
      ctx.arc(cx, cy, r + 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#2a3aa0';
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 40px sans-serif';
      ctx.fillText('24', cx, cy + 10);
      ctx.font = 'bold 9px sans-serif';
      ctx.fillText('HORAS', cx, cy + 24);
    } else if (text === 'Devoto express') {
      ctx.font = 'bold 91px sans-serif';
      ctx.fillText('Devoto', 512 - spanPx * 0.21, y + 94, spanPx * 0.5);
      ctx.fillStyle = '#7dc44b';
      ctx.font = 'italic 81px sans-serif';
      ctx.fillText('express', 512 + spanPx * 0.25, y + 91, spanPx * 0.44);
    } else if (text === 'farmashop') {
      // Yellow rounded cross, then the lowercase name.
      const cx = left + 46,
        cy = top + h / 2,
        arm = 15,
        len = 42;
      ctx.fillStyle = '#f2c500';
      ctx.beginPath();
      ctx.roundRect(cx - arm, cy - len, arm * 2, len * 2, 9);
      ctx.fill();
      ctx.beginPath();
      ctx.roundRect(cx - len, cy - arm, len * 2, arm * 2, 9);
      ctx.fill();
      ctx.fillStyle = background;
      ctx.fillRect(cx - 6, cy - 17, 12, 34);
      ctx.fillRect(cx - 17, cy - 6, 34, 12);
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'left';
      ctx.font = 'bold 76px sans-serif';
      ctx.fillText('farmashop', left + 100, top + 76, spanPx - 110);
    } else if (text === 'Grido') {
      ctx.font = '900 italic 91px sans-serif';
      ctx.fillText(text, 512, y + 95, spanPx * 0.85);
      ctx.fillStyle = '#fa453c';
      ctx.fillRect(404, y + 99, 41, 8);
    } else if (text === 'MURAL') {
      // Loose rendition of the Rivera mural: bands of orange, blue and green with dots and spirals.
      let seed = 7;
      const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      const x0 = left,
        W = spanPx,
        y0 = top - 12,
        H = row;
      const bands = ['#e8743b', '#f0a35a', '#3f7fd0', '#47b6a8', '#7a4fb4', '#e0457b', '#2f9e55'];
      bands.forEach((c, i) => {
        ctx.fillStyle = c;
        ctx.beginPath();
        ctx.moveTo(x0, y0 + H);
        for (let k = 0; k <= 24; k++) {
          const xx = x0 + (W * k) / 24,
            wave = Math.sin(k * 0.9 + i * 1.7) * 10 + Math.sin(k * 2.3 + i) * 5;
          ctx.lineTo(xx, y0 + H * (0.08 + i * 0.13) + wave);
        }
        ctx.lineTo(x0 + W, y0 + H);
        ctx.closePath();
        ctx.fill();
      });
      for (let k = 0; k < 70; k++) {
        const r = 2 + rnd() * 7;
        ctx.fillStyle = rnd() < 0.7 ? '#ffffff' : '#1d1d1f';
        ctx.beginPath();
        ctx.arc(x0 + rnd() * W, y0 + rnd() * H, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.strokeStyle = '#1d1d1f';
      ctx.lineWidth = 2;
      for (let k = 0; k < 9; k++) {
        const cx = x0 + rnd() * W,
          cy = y0 + 20 + rnd() * (H - 40);
        ctx.beginPath();
        for (let a = 0; a < 12; a += 0.3) ctx.lineTo(cx + Math.cos(a) * a * 1.2, cy + Math.sin(a) * a * 1.2);
        ctx.stroke();
      }
      ctx.fillStyle = '#1d1d1f';
      ctx.font = 'italic bold 22px serif';
      ctx.textAlign = 'left';
      ctx.fillText('Felices', x0 + W * 0.3, y0 + 40);
      ctx.font = 'italic 14px serif';
      ctx.fillText('los que trabajan', x0 + W * 0.42, y0 + 34);
    } else {
      if (text === 'Bocatti' || text === 'express') ctx.font = 'bold italic 83px sans-serif';
      if (text === 'OLAPLEX') ctx.font = '52px sans-serif';
      ctx.fillText(text, 512, y + 88, 950);
    }
    const plane = new THREE.PlaneGeometry(width, height);
    const uv = plane.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(
        i,
        0.5 + (uv.getX(i) - 0.5) * span,
        1 - (y + 12 + (1 - uv.getY(i)) * (row - 24)) / canvas.height
      );
    }
    plane.rotateY(angle);
    plane.translate(...position);
    return plane;
  });
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;
  const mesh = new THREE.Mesh(mergeGeometries(planes), new THREE.MeshStandardMaterial({ map }));
  mesh.material.onBeforeCompile = (shader) => {
    shader.uniforms.shopNight = night;
    shader.fragmentShader =
      'uniform float shopNight;\n' +
      shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * shopNight * .38;'
      );
  };
  // Backlit panels already have their own night emission. Adding the
  // ground spill again bleaches the lettering and its background.
  mesh.material.userData.noLampLight = true;
  mesh.name = 'Solano signs';
  mesh.userData.labels = panels.map((p) => p.text);
  return mesh;
}
