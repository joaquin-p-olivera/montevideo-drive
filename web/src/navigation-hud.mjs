// North stays up. Map and pointer conversion use the same metres-per-pixel
// scale, independent of CSS size, zoom level and display density.
const W = 240,
  YELLOW = '#ffcf33';
const poiColor = {
  Costa: '#69dfc9',
  Comercios: '#ffb782',
  Cruces: '#dbe7f4',
  Paradas: '#94bfff',
  Referencias: '#ccadff',
};
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const CSS = `
#mapbox.nav-hud {
  --size:clamp(212px,18vw,256px); width:var(--size); padding:0;
  background:#101b28f5; color:#f5f8fa; border:1px solid #bbd9ef45;
  box-shadow:0 4px 18px #07132150; border-radius:13px; overflow:hidden;
  font: 600 13px/1.25 system-ui,sans-serif; font-variant-numeric:tabular-nums;
}
.nav-hud #minimap {width:100%;height:auto;border-radius:0;background:#263342}
.nav-hud .nh-row {display:flex;align-items:center;gap:8px;padding:8px 9px}
.nav-hud .nh-row[hidden] {display:none}
.nav-hud .nh-guide {border-bottom:1px solid #ffffff25;padding:10px}
.nav-hud .nh-guide svg {width:36px;height:36px;border-radius:9px;flex:none;padding:5px;background:#ffcf33;color:#13202c}
.nav-hud .nh-wrap {flex:1;min-width:0}
.nav-hud .nh-label,.nav-hud .nh-detail,.nav-hud .nh-place {display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.nav-hud .nh-origin .nh-label,.nav-hud .nh-origin .nh-detail {white-space:normal}
.nav-hud .nh-label {font-size:15px;font-weight:750}
.nav-hud .nh-detail,.nav-hud .nh-meters {color:#c4d3e1;font-size:12px;margin-top:3px}
.nav-hud .nh-meters {color:#ffcf33}
.nav-hud .nh-meters:empty {display:none}
.nav-hud .nh-place {white-space:normal;font-size:12px;overflow-wrap:anywhere}
.nav-hud .nh-bar {border-top:1px solid #ffffff24}
.nav-hud .nh-open {display:flex;gap:5px;align-items:center;flex:none;background:#2a3b4c;padding:6px 8px;border-color:#90bad13d;font-size:12px}
.nav-hud .nh-open:hover {background:#3a5369}
.nav-hud .nh-open:focus-visible {outline:2px solid #ffcf33}
.nav-hud .nh-open svg {width:15px;height:15px;color:#ffcf33}
#diagnostics:not([hidden]) ~ #mapbox.nav-hud {left:12px;right:auto}
@media(max-width:850px) {
  #mapbox.nav-hud {--size:186px;font-size:12px}
  #interaction {max-width:calc(100vw - 412px)}
  #diagnostics:not([hidden]) ~ #interaction {left:calc(50% - 58px);max-width:calc(100vw - 535px)}
  .nav-hud .nh-label {font-size:13px}
}
@media(max-width:640px),(max-height:480px),(pointer:coarse) {
  #mapbox.nav-hud {--size:125px;top:84px;right:8px;bottom:auto}
  .nav-hud .nh-row {padding:5px;gap:4px}
  .nav-hud .nh-guide svg {width:23px;height:23px;padding:2px}
  .nav-hud .nh-label,.nav-hud .nh-detail {font-size:11px}
  .nav-hud .nh-bar .nh-wrap {display:none}
  .nav-hud .nh-open {justify-content:center;width:100%}
  #interaction {max-width:calc(100vw - 28px)}
  #diagnostics:not([hidden]) ~ #mapbox.nav-hud {display:none}
  #diagnostics:not([hidden]) ~ #interaction {left:12px;transform:none;max-width:calc(100vw - 342px)}
}
`;

const streetNames = {
  'AV MCAL FRANCISCO SOLANO LOPEZ': 'Av. Solano López',
  'AV GRAL RIVERA': 'Av. Rivera',
  'BV JOSE BATLLE Y ORDOÑEZ': 'Bv. Batlle y Ordóñez',
  'RBLA REPUBLICA DE CHILE': 'Rbla. Rep. de Chile',
  'AV ING JUANA PEREYRA': 'Av. Juana Pereyra',
  'JOSE GESTAL': 'José Gestal',
  'PEREZ GOMAR': 'Pérez Gomar',
};
export function streetName(name = '') {
  return (
    streetNames[name] ??
    (name || '')
      .toLowerCase()
      .replace(/\b\w/g, (c) => c.toUpperCase())
      .replace(/^Av /, 'Av. ')
      .replace(/^Psje /, 'Psje. ')
      .replace(/ De /g, ' de ')
  );
}
function distance(m) {
  return m >= 1000 ? (m / 1000).toFixed(1).replace('.', ',') + ' km' : Math.max(0, Math.round(m)) + ' m';
}

const icons = {
  left: 'M19 21v-7a6 6 0 0 0-6-6H3m5-5L3 8l5 5',
  right: 'M5 21v-7a6 6 0 0 1 6-6h10m-5-5 5 5-5 5',
  straight: 'M12 21V3M5 10l7-7 7 7',
  uturn: 'M19 21V10a7 7 0 0 0-14 0v7m-4-4 4 4 4-4',
  arrive: 'M5 21V3l14 4-14 5',
  arrived: 'm4 12 5 5L20 6',
  origin: 'M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0M12 1v5m0 12v5M1 12h5m12 0h5',
  unreachable: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M6 18 18 6',
};
const maneuvers = {
  left: 'Izquierda',
  right: 'Derecha',
  straight: 'Seguí recto',
  uturn: 'Giro en U',
  arrive: 'Destino',
};

function directions(nav, mode) {
  if (nav.destination?.taxi) {
    if (nav.status === 'unreachable') return ['unreachable', 'Sin ruta', 'Volvé a la calle'];
    if (nav.status === 'arrived') return ['arrive', 'Parada de taxi', 'Frená en la marca'];
  }
  if (mode === 'car' && nav.missingProjection === 'origin')
    return ['origin', 'Buscando origen', 'Recálculo al avanzar'];
  if (mode === 'car' && nav.missingProjection === 'destination')
    return ['unreachable', 'Sin acceso', 'Elegí otro destino'];
  if (nav.status === 'unreachable') return ['unreachable', 'Sin ruta', 'Elegí otro destino'];
  if (nav.status === 'arrived')
    return nav.walkDistance > 6
      ? ['arrive', 'Tramo final', distance(nav.walkDistance) + ' a pie al destino']
      : ['arrived', 'Llegaste', nav.street ? streetName(nav.street) : 'Fin de la ruta'];
  const street = nav.street && streetName(nav.street);
  const turn = nav.turn;
  return [
    turn,
    maneuvers[turn] + ' · ' + distance(nav.turnDistance),
    street || (nav.mode === 'walk' ? 'A pie' : 'Seguí la ruta'),
  ];
}

// Rasterise terrain once at the native 2 m grid, then draw the vector road
// network over it at higher resolution. Green is a coastal open-space tint.
const terrainCache = new WeakMap();
export function buildTerrainLayer(ground) {
  if (terrainCache.has(ground)) return terrainCache.get(ground);
  const { nx, ny, height, flags, roofTop } = ground;
  const terrain = document.createElement('canvas');
  terrain.width = nx;
  terrain.height = ny;
  const paint = terrain.getContext('2d');
  const image = paint.createImageData(nx, ny);
  const sea = [18, 55, 70],
    sand = [139, 126, 96],
    green = [48, 79, 70];
  const land = [38, 51, 66],
    block = [54, 70, 86],
    paved = [71, 89, 108];
  for (let i = 0; i < nx * ny; i++) {
    const rgb =
      height[i] < -0.05
        ? sea
        : roofTop[i]
          ? block
          : flags[i] & 4
            ? paved
            : height[i] < 1.7
              ? sand
              : height[i] < 7 && !(flags[i] & 1)
                ? green
                : land;
    image.data.set(rgb, 4 * i);
    image.data[4 * i + 3] = 255;
  }
  paint.putImageData(image, 0, 0);
  terrainCache.set(ground, terrain);
  return terrain;
}

function buildAtlas(ground, network) {
  const { w, h } = ground;
  const terrain = buildTerrainLayer(ground);
  const atlas = document.createElement('canvas');
  atlas.width = w * 2;
  atlas.height = h * 2;
  const ctx = atlas.getContext('2d');
  ctx.drawImage(terrain, 0, 0, atlas.width, atlas.height);
  ctx.setTransform(2, 0, 0, -2, w, h);
  ctx.lineJoin = ctx.lineCap = 'round';
  const streets = [],
    labels = [];
  for (const major of [false, true]) {
    for (const road of network) {
      if (!!road.major !== major) continue;
      ctx.beginPath();
      const pts = road.pts;
      for (const [x, y] of pts) ctx.lineTo(x, y);
      ctx.strokeStyle = major ? '#9cb0bc' : '#627584';
      ctx.lineWidth = clamp(road.width || 6, major ? 7 : 4, major ? 12 : 7);
      ctx.stroke();
      if (!road.name) continue;
      const name = streetName(road.name);
      let travelled = 0,
        next = 40;
      for (let i = 1; i < pts.length; i++) {
        const [x, y] = pts[i - 1],
          dx = pts[i][0] - x,
          dy = pts[i][1] - y;
        const length2 = dx * dx + dy * dy;
        if (!length2) continue;
        streets.push({ x, y, dx, dy, length2, name });
        const length = Math.sqrt(length2);
        for (; next <= travelled + length; next += 110) {
          const t = (next - travelled) / length;
          labels.push({ x: x + dx * t, y: y + dy * t, name, angle: Math.atan(-dy / dx) });
        }
        travelled += length;
      }
    }
  }
  return { atlas, streets, labels: labels.reverse() };
}

function nearestStreet(streets, pos) {
  let best = 28 ** 2,
    name = 'Buceo';
  for (const s of streets) {
    const x = pos.x - s.x,
      y = pos.y - s.y;
    const t = clamp((x * s.dx + y * s.dy) / s.length2, 0, 1);
    const d = (x - t * s.dx) ** 2 + (y - t * s.dy) ** 2;
    if (d < best) {
      best = d;
      name = s.name;
    }
  }
  return name;
}

function drawMap(ctx, atlas, labels, places, view, frame) {
  const { pos, yaw, parked, nav } = view;
  const { x, y, scale, h } = frame;
  const sx = (px) => (px - x) * scale,
    sy = (py) => (y - py) * scale;
  const dot = (u, v, r, fill, edge, width) => {
    ctx.beginPath();
    ctx.arc(u, v, r, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = width;
    ctx.strokeStyle = edge;
    ctx.stroke();
  };
  ctx.setTransform(2, 0, 0, 2, 0, 0);
  ctx.drawImage(
    atlas,
    (x + atlas.width / 4) * 2,
    (atlas.height / 4 - y) * 2,
    (W * 2) / scale,
    (h * 2) / scale,
    0,
    0,
    W,
    h
  );
  ctx.lineJoin = ctx.lineCap = 'round';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '650 11px system-ui';
  const px = clamp(sx(pos.x), 14, W - 14),
    py = clamp(sy(pos.y), 14, h - 14);
  const destination = nav?.destination;
  // Pin distant goals to the viewport edge along the player's sightline.
  const marker = (p) => {
    const dx = sx(p.x) - px,
      dy = sy(p.y) - py;
    const factor = Math.min(
      1,
      (dx < 0 ? 11 - px : W - 11 - px) / (dx || 1),
      (dy < 0 ? 11 - py : h - 11 - py) / (dy || 1)
    );
    return [px + dx * factor, py + dy * factor];
  };
  const used = [[px, py]];
  if (destination) used.push(marker(destination));
  if (parked) used.push(marker(parked));
  const showNorth = !used.some(([u, v]) => u < 38 && v < 38);
  const showScale = !used.some(([u, v]) => u < 63 && v > h - 42);
  if (showNorth) used.push([17, 17]);
  if (showScale) used.push([29, h - 14]);
  for (const place of places) {
    const u = sx(place.x),
      v = sy(place.y);
    if (u < 6 || u > W - 6 || v < 6 || v > h - 6) continue;
    if (used.some(([a, b]) => Math.hypot(a - u, b - v) < 16)) continue;
    dot(u, v, 3.4, poiColor[place.category] ?? '#c3dfeb', '#132638', 1.5);
    used.push([u, v]);
  }

  if (view.mode !== 'drone') {
    const shown = new Set();
    for (const l of labels) {
      const u = sx(l.x),
        v = sy(l.y);
      if (u < 18 || v < 14 || u > W - 18 || v > h - 14 || shown.has(l.name)) continue;
      const r = ctx.measureText(l.name).width / 2;
      const a = Math.cos(l.angle),
        b = Math.sin(l.angle);
      if (Math.min(u, W - u) < r * a + 10 || Math.min(v, h - v) < r * Math.abs(b) + 10) continue;
      if (
        used.some(
          ([x, y]) => Math.abs((u - x) * a + (v - y) * b) < r + 15 && Math.abs((v - y) * a - (u - x) * b) < 15
        )
      )
        continue;
      ctx.save();
      ctx.translate(u, v);
      ctx.rotate(l.angle);
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#213243';
      ctx.fillStyle = '#eef4f9';
      ctx.strokeText(l.name, 0, 0);
      ctx.fillText(l.name, 0, 0);
      ctx.restore();
      used.push([u, v]);
      shown.add(l.name);
      if (shown.size === 2) break;
    }
  }
  if (nav?.status === 'active' && nav.points.length) {
    ctx.beginPath();
    for (const p of nav.points) ctx.lineTo(sx(p.x), sy(p.y));
    ctx.lineWidth = 7;
    ctx.strokeStyle = '#172433';
    ctx.stroke();
    if (nav.mode === 'walk') ctx.setLineDash([3, 6]);
    ctx.lineWidth = 4;
    ctx.strokeStyle = YELLOW;
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if (parked) {
    let [u, v] = marker(parked);
    if (Math.hypot(u - px, v - py) < 20) {
      const a = Math.atan2(v - py, u - px);
      u = clamp(px + Math.cos(a) * 22, 10, W - 10);
      v = clamp(py + Math.sin(a) * 22, 10, h - 10);
    }
    dot(u, v, 8, '#1266bd', '#fff', 1.6);
    ctx.fillStyle = '#fff';
    ctx.fillText('P', u, v);
  }
  if (destination) {
    const [u, v] = marker(destination);
    if (Math.hypot(u - px, v - py) < 10) {
      dot(px, py, 13, 'transparent', YELLOW, 2);
    } else {
      dot(u, v, 8, YELLOW, '#15212f', 2);
      dot(u, v, 3, '#162331', '#162331', 1);
    }
  }
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(-yaw);
  ctx.fillStyle = '#68cbff';
  ctx.strokeStyle = '#0e1c2a';
  ctx.beginPath();
  ctx.moveTo(12, 0);
  ctx.lineTo(-8, 8);
  ctx.lineTo(-5, 0);
  ctx.lineTo(-8, -8);
  ctx.closePath();
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.fill();
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.restore();

  if (showNorth) {
    dot(17, 17, 11, '#10202fe6', '#ffffff50', 1);
    ctx.fillStyle = '#fff';
    ctx.fillText('N', 17, 17);
  }
  if (!showScale) return;
  ctx.fillStyle = '#fff';
  const metres = scale < 0.4 ? 100 : scale < 1 ? 50 : 25;
  const len = metres * scale;
  ctx.strokeStyle = '#10202f';
  ctx.lineWidth = 3;
  ctx.strokeText(metres + ' m', 11 + len / 2, h - 20);
  ctx.fillText(metres + ' m', 11 + len / 2, h - 20);
  ctx.beginPath();
  ctx.moveTo(11, h - 12);
  ctx.lineTo(11, h - 9);
  ctx.lineTo(11 + len, h - 9);
  ctx.lineTo(11 + len, h - 12);
  ctx.stroke();
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 1.4;
  ctx.stroke();
}

export function createNavigationHud({ ground, network, places = [], onOpen, onPick }) {
  const { atlas, streets, labels } = buildAtlas(ground, network);
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.append(style);
  const box = document.getElementById('mapbox'),
    canvas = document.getElementById('minimap');
  const ctx = canvas.getContext('2d');
  box.classList.add('nav-hud');
  canvas.width = W * 2;
  canvas.title = 'Clic en el minimapa para ir con el dron';
  canvas.setAttribute('aria-label', canvas.title);
  const svg =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">';
  box.insertAdjacentHTML(
    'afterbegin',
    `<div class="nh-row nh-guide" hidden>
    ${svg}<path/></svg><div class="nh-wrap"><span class="nh-label"></span><span class="nh-detail"></span></div></div>`
  );
  box.insertAdjacentHTML(
    'beforeend',
    `<div class="nh-row nh-bar"><div class="nh-wrap">
    <span class="nh-place"></span><span class="nh-meters"></span></div>
    <button class="nh-open" type="button" aria-keyshortcuts="M">${svg}<path d="M2 5l7-3 6 3 7-3v17l-7 3-6-3-7 3zM9 2v17m6-14v17"/></svg>Mapa · M</button></div>`
  );
  const guide = box.querySelector('.nh-guide'),
    arrow = guide.querySelector('path');
  const label = box.querySelector('.nh-label'),
    detail = box.querySelector('.nh-detail');
  const place = box.querySelector('.nh-place'),
    meters = box.querySelector('.nh-meters');
  box.querySelector('.nh-open').addEventListener('click', () => onOpen());
  let frame,
    last = {},
    street,
    anchor;
  canvas.addEventListener('click', (event) => {
    if (!frame) return;
    const r = canvas.getBoundingClientRect();
    onPick(
      frame.x + (W * (event.clientX - r.left)) / r.width / frame.scale,
      frame.y - (frame.h * (event.clientY - r.top)) / r.height / frame.scale
    );
  });

  function update({ pos, yaw, mode, parked, nav }) {
    const active = nav?.status === 'active',
      destination = nav?.destination;
    const points = active ? nav.points : null;
    const status = nav?.status;
    // Avoid repaints from subpixel movement or a stationary physics body.
    if (
      mode === last.mode &&
      Math.abs(yaw - last.yaw) < 0.005 &&
      Math.abs(pos.x - last.x) < 0.1 &&
      Math.abs(pos.y - last.y) < 0.1 &&
      status === last.status &&
      destination === last.destination &&
      points === last.points &&
      Math.round(nav?.remaining || 0) === last.remaining &&
      nav?.turn === last.turn &&
      parked?.x === last.parkX &&
      parked?.y === last.parkY
    )
      return;
    last = {
      mode,
      yaw,
      x: pos.x,
      y: pos.y,
      status,
      destination,
      points,
      turn: nav?.turn,
      remaining: Math.round(nav?.remaining || 0),
      parkX: parked?.x,
      parkY: parked?.y,
    };
    const h = mode === 'drone' ? (W * ground.h) / ground.w : 156;
    const scale = mode === 'drone' ? W / ground.w : mode === 'walk' ? 1.2 : 0.72;
    const left = clamp(pos.x - W / (2 * scale), -ground.w / 2, ground.w / 2 - W / scale);
    const top = clamp(pos.y + h / (2 * scale), h / scale - ground.h / 2, ground.h / 2);
    frame = { x: left, y: top, h, scale };
    if (canvas.height !== Math.round(2 * h)) canvas.height = Math.round(2 * h);
    drawMap(ctx, atlas, labels, places, { pos, yaw, parked, nav, mode }, frame);

    if (guide.hidden !== !destination) guide.hidden = !destination;
    if (destination) {
      const [icon, title, text] = directions(nav, mode);
      if (arrow.getAttribute('d') !== icons[icon]) {
        guide.classList.toggle('nh-origin', icon === 'origin');
        arrow.setAttribute('d', icons[icon]);
      }
      if (label.textContent !== title) label.textContent = title;
      if (detail.textContent !== text) detail.textContent = text;
    } else if (!anchor || Math.hypot(pos.x - anchor.x, pos.y - anchor.y) > 5) {
      street = nearestStreet(streets, pos);
      anchor = { x: pos.x, y: pos.y };
    }
    const name = destination ? destination.name || 'Destino marcado' : street;
    if (place.textContent !== name) place.textContent = place.title = name;
    const leftText = active ? distance(nav.remaining) + ' restantes' : '';
    if (meters.textContent !== leftText) meters.textContent = leftText;
  }
  return { update };
}
