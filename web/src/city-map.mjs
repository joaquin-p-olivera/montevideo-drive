import { buildTerrainLayer, streetName } from './navigation-hud.mjs';

// North-up map. One screen scale for both axes, always in metres.
const colors = {
  Costa: '#69dfc9',
  Comercios: '#ffb782',
  Cruces: '#dbe7f4',
  Paradas: '#94bfff',
  Referencias: '#ccadff',
};
const yellow = '#ffcf33',
  blue = '#68cbff';
const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
const metres = (n) => (n < 1000 ? Math.round(n) + ' m' : (n / 1000).toFixed(1).replace('.', ',') + ' km');
const icon = (d) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="${d}"/></svg>`;
const pin = icon(
  'M19 10c0 5-7 12-7 12S5 15 5 10a7 7 0 1 1 14 0 M14.5 10a2.5 2.5 0 1 1 -5 0a2.5 2.5 0 1 1 5 0'
);
const markup = `
<style>
#city-map { width:min(94vw,1290px); height:min(92dvh,910px); max-width:none; max-height:none;
  padding:0; margin:auto; border:1px solid #415063; border-radius:18px; background:#131e2b;
  box-shadow:0 30px 100px #0009; color:#f2f6fa; font:14px/1.35 system-ui,sans-serif; overflow:hidden; }
#city-map::backdrop { background:#040c18ab; backdrop-filter:blur(5px) }
#city-map[open] { display:grid; grid-template-columns:clamp(266px,24vw,333px) minmax(0,1fr) }
#city-map * { box-sizing:border-box }
#city-map svg { width:20px; height:20px; flex:none }
#city-map aside { display:flex; flex-direction:column; min-height:0; border-right:1px solid #ffffff1a }
#city-map header { padding:22px 22px 16px; border-bottom:1px solid #ffffff16 }
#city-map small, #city-map h3 { color:#93a9bd; font-size:11px; letter-spacing:.13em; font-weight:700; text-transform:uppercase }
#city-map h2 { margin:3px 0 0; font-size:30px; letter-spacing:-.04em; line-height:1.18 }
#city-map h3 { margin:19px 10px 6px; display:flex; align-items:center; gap:8px }
#city-map h3::before { content:''; border-radius:50%; background:var(--dot); width:8px; height:8px }
#city-map .places { padding:0 11px 12px; overflow:auto; flex:1; scrollbar-width:thin; scrollbar-color:#425468 transparent }
#city-map button { color:inherit; font:inherit; display:flex; align-items:center; justify-content:center; gap:8px;
  background:#152332f5; border:1px solid #ffffff22; border-radius:9px; padding:9px; cursor:pointer }
#city-map button:hover { background:#2d4155 }
#city-map :focus-visible { outline:2px solid #ffcf33; outline-offset:-2px }
#city-map .places button { text-align:left; width:100%; justify-content:space-between; font-weight:500; font-size:13px; border:0; background:transparent }
#city-map .places button:hover, #city-map .places button.hover { background:#26384b }
#city-map .places button[aria-pressed=true] { background:#ffcf3317; color:#ffcf33 }
#city-map .places span { max-width:75% }
#city-map .places em { font:12px system-ui; color:#9bb0c6; white-space:nowrap; font-variant-numeric:tabular-nums }
#city-map footer { padding:16px 20px 20px; background:#1c2b3c; border-top:1px solid #ffffff16 }
#city-map footer b { display:flex; align-items:center; gap:6px; font-size:15px }
#city-map footer svg { color:#ffcf33 }
#city-map p { margin:6px 0 0; color:#bdd0df; font-size:13px }
#city-map footer button { margin-top:12px; width:100%; font-size:13px; font-weight:600 }
#city-map footer button[hidden] { display:none }
#city-map .chart { position:relative; min-width:0; min-height:0; background:#182633 }
#city-map canvas { width:100%; height:100%; display:block; cursor:grab; touch-action:none; background:repeating-linear-gradient(135deg,#ffffff05 0 1px,transparent 1px 12px) }
#city-map canvas:active { cursor:grabbing }
#city-map .close, #city-map .controls, #city-map .legend, #city-map .north { position:absolute; box-shadow:0 3px 12px #0003 }
#city-map .close { right:16px; top:16px; font-size:13px }
#city-map .controls { display:grid; gap:5px; right:16px; bottom:18px }
#city-map .north { top:16px; left:16px; padding:7px 10px; border-radius:20px; font-size:11px; font-weight:bold; text-align:center; background:#142231db; pointer-events:none }
#city-map .north svg { display:block; width:15px; height:15px; color:#ffcf33 }
#city-map .legend { display:flex; gap:14px; align-items:center; left:16px; bottom:18px; padding:10px 14px; border-radius:10px; font-size:12px; background:#12202edb; pointer-events:none }
#city-map .scale { text-align:center; font-size:11px; border:1px solid #bdcfde; border-top:none; line-height:1.05; padding-bottom:2px }
#city-map .legend span::before { content:''; display:inline-block; width:8px; height:8px; background:#68cbff; border-radius:50%; margin-right:6px }
#city-map .legend span:last-child::before { background:#ffcf33 }
@media(max-width:890px) { #city-map .legend span { display:none } }
</style>
<aside>
<header><small>Montevideo · Mapa</small><h2 id="map-title">Buceo</h2></header>
<div class="places"></div>
<footer>
<div aria-live="polite"><b>${pin}<span>Elegí un destino</span></b><p></p></div>
<button type="button" hidden>Cancelar ruta</button>
</footer>
</aside>
<div class="chart">
<canvas tabindex="0" aria-label="Mapa de Buceo. Mové el mapa con las flechas, marcá el centro con Enter y ajustá el zoom con más y menos."></canvas>
<div class="north">N${icon('M12 2l8 18-8-5-8 5z')}</div>
<button class="close" type="button" autofocus title="Cerrar mapa (Esc)">Cerrar ${icon('M6 6l12 12M6 18L18 6')}</button>
<div class="controls">
<button title="Acercar" aria-label="Acercar">${icon('M5 12h14M12 5v14')}</button>
<button title="Alejar" aria-label="Alejar">${icon('M5 12h14')}</button>
<button title="Centrar en mi posición" aria-label="Centrar en mi posición">${icon('M12 2v4M12 18v4M2 12h4M18 12h4M19 12a7 7 0 1 1-14 0a7 7 0 1 1 14 0M13 12a1 1 0 1 1-2 0a1 1 0 1 1 2 0')}</button>
<button title="Ver todo Buceo" aria-label="Ver todo Buceo">${icon('M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5')}</button>
</div>
<div class="legend"><div class="scale"></div><span>Tu ubicación</span><span>Destino</span></div>
</div>`;

export function createCityMap({ ground, network, places, onDestination, onClear, onClose }) {
  const dialog = document.createElement('dialog');
  dialog.id = 'city-map';
  dialog.setAttribute('aria-labelledby', 'map-title');
  dialog.innerHTML = markup;
  document.body.append(dialog);
  const $ = (selector) => dialog.querySelector(selector);
  const canvas = $('canvas'),
    ctx = canvas.getContext('2d');
  const entries = new Map(),
    labels = [];
  let view, base, w, h, scale, minScale, drag, hover, frame, selected;
  const center = { x: 0, y: 0 };
  const X = (x) => w / 2 + (x - center.x) * scale;
  const Y = (y) => h / 2 - (y - center.y) * scale;
  function invalidate() {
    if (dialog.open && !frame) frame = requestAnimationFrame(draw);
  }
  function fit() {
    scale = minScale;
    center.x = center.y = 0;
    invalidate();
  }
  function pan(x, y) {
    center.x = clamp(x, -ground.w / 2, ground.w / 2);
    center.y = clamp(y, -ground.h / 2, ground.h / 2);
    invalidate();
  }
  function zoom(factor, px = w / 2, py = h / 2) {
    const before = scale;
    scale = clamp(scale * factor, minScale, minScale * 8);
    const offset = 1 / before - 1 / scale;
    pan(center.x + (px - w / 2) * offset, center.y - (py - h / 2) * offset);
  }
  function resize() {
    if (!dialog.open) return;
    const ratio = Math.min(2, window.devicePixelRatio);
    w = canvas.clientWidth;
    h = canvas.clientHeight;
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const fraction = scale / minScale || 1;
    minScale = Math.min((w - 24) / ground.w, (h - 24) / ground.h);
    scale = fraction * minScale;
    invalidate();
  }
  function dot(x, y, r, fill, stroke, width = 2) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.lineWidth = width;
      ctx.strokeStyle = stroke;
      ctx.stroke();
    }
  }
  function reserve(x, y, rx, ry) {
    labels.push({ x, y, rx, ry });
  }
  function label(text, x, y, angle, color, font) {
    ctx.font = font + 'px system-ui';
    const half = ctx.measureText(text).width / 2;
    const rx = Math.abs(Math.cos(angle)) * half + 9,
      ry = Math.abs(Math.sin(angle)) * half + 9;
    if (
      x - rx < 4 ||
      x + rx > w - 4 ||
      y - ry < 4 ||
      y + ry > h - 4 ||
      labels.some((l) => Math.abs(l.x - x) < l.rx + rx && Math.abs(l.y - y) < l.ry + ry)
    )
      return false;
    reserve(x, y, rx, ry);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.strokeStyle = '#152535';
    ctx.lineWidth = 3.5;
    ctx.strokeText(text, 0, 0);
    ctx.fillStyle = color;
    ctx.fillText(text, 0, 0);
    ctx.restore();
    return true;
  }

  const roads = network
    .filter((r) => r.pts.length > 1)
    .map(({ pts, name, major, width, direction }) => {
      const [x, y] = pts[0],
        [endX, endY] = pts.at(-1);
      const length = Math.hypot(endX - x, endY - y);
      const mid = Math.floor(pts.length / 2),
        a = pts[mid - 1],
        b = pts[Math.min(mid + 1, pts.length - 1)];
      let angle = Math.atan2(a[1] - b[1], b[0] - a[0]);
      if (Math.abs(angle) > Math.PI / 2) angle -= Math.sign(angle) * Math.PI;
      return {
        pts,
        direction,
        name: name && streetName(name),
        major,
        width,
        length,
        angle,
        mx: (a[0] + b[0]) / 2,
        my: (a[1] + b[1]) / 2,
      };
    })
    .sort((a, b) => Number(b.major) - Number(a.major) || b.length - a.length);

  function draw() {
    frame = null;
    if (!dialog.open) return;
    labels.length = 0;
    ctx.clearRect(0, 0, w, h);
    ctx.lineCap = ctx.lineJoin = 'round';
    const x0 = X(-ground.w / 2),
      y0 = Y(ground.h / 2);
    ctx.drawImage(base, x0, y0, ground.w * scale, ground.h * scale);
    ctx.strokeStyle = '#91afbe33';
    ctx.lineWidth = 1;
    ctx.strokeRect(x0, y0, ground.w * scale, ground.h * scale);
    for (const major of [false, true])
      for (const road of roads) {
        if (!!road.major !== major) continue;
        ctx.beginPath();
        for (const [x, y] of road.pts) ctx.lineTo(X(x), Y(y));
        ctx.lineWidth = Math.max(major ? 3.5 : 1.7, Math.min(18, (road.width || 6) * scale * 0.63));
        ctx.strokeStyle = major ? '#9cb0bc' : '#627584';
        ctx.stroke();
      }
    // Follow the original point order, independently of label rotation.
    // An unverified segment stays unmarked even if two_way is false.
    if (scale >= 1.4)
      for (const { pts, direction, major } of roads) {
        if (direction !== 'forward' && direction !== 'reverse') continue;
        let until = 32;
        for (let i = 1; i < pts.length; i++) {
          const [x, y] = pts[i - 1],
            dx = pts[i][0] - x,
            dy = pts[i][1] - y;
          const len = Math.hypot(dx, dy) * scale;
          for (; until < len; until += 112) {
            ctx.save();
            ctx.translate(X(x + (dx * until) / len), Y(y + (dy * until) / len));
            ctx.rotate(Math.atan2(-dy, dx) + (direction === 'reverse' ? Math.PI : 0));
            ctx.strokeStyle = major ? '#354958' : '#d1e1ec';
            ctx.lineWidth = 1.8;
            ctx.beginPath();
            ctx.moveTo(-4, 0);
            ctx.lineTo(4, 0);
            ctx.moveTo(0.5, -3.5);
            ctx.lineTo(4, 0);
            ctx.lineTo(0.5, 3.5);
            ctx.stroke();
            ctx.restore();
          }
          until -= len;
        }
      }
    const { pos, yaw, parked, nav } = view,
      dest = nav?.destination;
    if (nav?.points?.length > 1) {
      // Last walking leg is a distance hint, not a computed foot route.
      if (dest && nav.walkDistance > 6) {
        const last = nav.points.at(-1);
        ctx.beginPath();
        ctx.moveTo(X(last.x), Y(last.y));
        ctx.lineTo(X(dest.x), Y(dest.y));
        ctx.lineWidth = 3;
        ctx.setLineDash([1, 6]);
        ctx.strokeStyle = yellow;
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.beginPath();
      for (const p of nav.points) ctx.lineTo(X(p.x), Y(p.y));
      ctx.lineWidth = 8;
      ctx.strokeStyle = '#13202c';
      ctx.stroke();
      ctx.lineWidth = 4.5;
      ctx.strokeStyle = yellow;
      ctx.stroke();
    }
    reserve(25, 35, 32, 39);
    reserve(w - 50, 35, 60, 28);
    reserve(w - 34, h - 94, 26, 100);
    reserve(160, h - 32, 170, 26);
    reserve(X(pos.x), Y(pos.y), 17, 17);
    if (dest) reserve(X(dest.x), Y(dest.y) - 14, 16, 18);
    if (parked) reserve(X(parked.x), Y(parked.y), 14, 14);
    for (const p of entries.keys()) {
      const x = X(p.x),
        y = Y(p.y),
        color = colors[p.category] || '#dedfff';
      reserve(x, y, 8, 8);
      if (p === hover) dot(x, y, 16, color + '44');
      dot(x, y, p === hover ? 8 : 5.5, color, '#0d1b2a', 2);
    }
    const used = new Set();
    for (const r of roads) {
      if (!r.name || used.has(r.name) || r.length * scale < (r.major ? 54 : 100)) continue;
      if (
        label(
          r.name,
          X(r.mx),
          Y(r.my),
          r.angle,
          r.major ? '#f9fbff' : '#c3d2de',
          r.major ? '600 12' : '500 11'
        )
      )
        used.add(r.name);
    }
    label('RÍO DE LA PLATA', X(240), Y(-270), 0, '#79aaba', '600 13');
    if (parked) {
      const x = X(parked.x),
        y = Y(parked.y);
      dot(x, y, 11, '#22466b', '#b0d9ff');
      ctx.font = 'bold 14px system-ui';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'white';
      ctx.fillText('P', x, y);
    }
    if (dest) {
      const x = X(dest.x),
        y = Y(dest.y);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - 9, y - 13);
      ctx.arc(x, y - 19, 11, 2.55, Math.PI * 2 + 0.59);
      ctx.closePath();
      ctx.fillStyle = yellow;
      ctx.strokeStyle = '#17202b';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fill();
      dot(x, y - 19, 4, '#152535');
    }
    ctx.save();
    ctx.translate(X(pos.x), Y(pos.y));
    ctx.rotate(-yaw);
    dot(0, 0, 18, '#68cbff33');
    ctx.beginPath();
    ctx.moveTo(13, 0);
    ctx.lineTo(-9, -9);
    ctx.lineTo(-5, 0);
    ctx.lineTo(-9, 9);
    ctx.closePath();
    ctx.fillStyle = blue;
    ctx.fill();
    ctx.strokeStyle = 'white';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
    if (hover && X(hover.x) >= 0 && X(hover.x) < w && Y(hover.y) >= 0 && Y(hover.y) < h) {
      ctx.font = '600 13px system-ui';
      const half = ctx.measureText(hover.name).width / 2 + 12;
      const x = clamp(X(hover.x), half + 5, w - half - 5),
        y = Y(hover.y) < 50 ? Y(hover.y) + 30 : Y(hover.y) - 32;
      ctx.fillStyle = '#0d1928';
      ctx.beginPath();
      ctx.roundRect(x - half, y - 15, half * 2, 30, 7);
      ctx.fill();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#fff';
      ctx.fillText(hover.name, x, y);
    }
    if (canvas.matches(':focus-visible')) {
      dot(w / 2, h / 2, 5, '#ffffff88', '#142433');
    }
    const length = [10, 20, 50, 100, 200, 500].find((n) => n * scale >= 45) || 500;
    $('.scale').textContent = length + ' m';
    $('.scale').style.width = length * scale + 'px';
  }

  function highlight(place) {
    if (place === hover) return;
    entries.get(hover)?.classList.remove('hover');
    hover = place;
    entries.get(place)?.classList.add('hover');
    invalidate();
  }
  function nearest(px, py) {
    let best,
      d = 13;
    for (const p of entries.keys()) {
      const q = Math.hypot(X(p.x) - px, Y(p.y) - py);
      if (q < d) {
        best = p;
        d = q;
      }
    }
    return best;
  }
  function choose(px, py) {
    if (view.nav?.destination?.taxi) return;
    const place = nearest(px, py);
    const x = center.x + (px - w / 2) / scale,
      y = center.y - (py - h / 2) / scale;
    if (place) onDestination({ x: place.x, y: place.y, name: place.name });
    else if (Math.abs(x) < ground.w / 2 && Math.abs(y) < ground.h / 2) onDestination({ x, y });
  }

  const list = $('.places');
  for (const category of new Set(places.map((p) => p.category))) {
    const title = document.createElement('h3');
    title.textContent = category;
    title.style.setProperty('--dot', colors[category] || '#eee');
    list.append(title);
    for (const p of places.filter((p) => p.category === category)) {
      const row = document.createElement('button');
      row.type = 'button';
      row.innerHTML = '<span></span><em></em>';
      row.firstChild.textContent = p.name;
      row.lastChild.title = 'Distancia en línea recta';
      row.onclick = () => onDestination({ x: p.x, y: p.y, name: p.name });
      row.onpointerenter = row.onfocus = () => highlight(p);
      row.onpointerleave = row.onblur = () => highlight();
      entries.set(p, row);
      list.append(row);
    }
  }

  canvas.onpointerdown = (e) => {
    if (e.button !== 0) return;
    canvas.setPointerCapture(e.pointerId);
    drag = { x: e.clientX, y: e.clientY, fromX: center.x, fromY: center.y };
  };
  canvas.onpointermove = (e) => {
    if (!drag) {
      highlight(nearest(e.offsetX, e.offsetY));
      canvas.style.cursor = hover ? 'pointer' : '';
      return;
    }
    const dx = e.clientX - drag.x,
      dy = e.clientY - drag.y;
    if (Math.hypot(dx, dy) > 4) drag.moved = true;
    if (drag.moved) {
      highlight();
      canvas.style.cursor = 'grabbing';
      pan(drag.fromX - dx / scale, drag.fromY + dy / scale);
    }
  };
  canvas.onpointerup = (e) => {
    if (drag && !drag.moved) choose(e.offsetX, e.offsetY);
    drag = null;
    canvas.style.cursor = '';
  };
  canvas.onlostpointercapture = () => {
    drag = null;
  };
  canvas.onpointerleave = () => highlight();
  canvas.onwheel = (e) => {
    e.preventDefault();
    highlight();
    zoom(e.deltaY > 0 ? 1 / 1.18 : 1.18, e.offsetX, e.offsetY);
  };
  canvas.onfocus = canvas.onblur = invalidate;
  canvas.onkeydown = (e) => {
    const step = 42 / scale;
    switch (e.key) {
      case 'ArrowUp':
        pan(center.x, center.y + step);
        break;
      case 'ArrowDown':
        pan(center.x, center.y - step);
        break;
      case 'ArrowLeft':
        pan(center.x - step, center.y);
        break;
      case 'ArrowRight':
        pan(center.x + step, center.y);
        break;
      case '=':
      case '+':
        zoom(1.4);
        break;
      case '-':
        zoom(1 / 1.4);
        break;
      case 'Enter':
        choose(w / 2, h / 2);
        break;
      default:
        return;
    }
    e.preventDefault();
    highlight();
  };
  const [plus, minus, locate, overview] = dialog.querySelectorAll('.controls button');
  plus.onclick = () => zoom(1.4);
  minus.onclick = () => zoom(1 / 1.4);
  locate.onclick = () => {
    scale = Math.max(scale, minScale * 2);
    pan(view.pos.x, view.pos.y);
  };
  overview.onclick = fit;
  $('.close').onclick = () => onClose();
  $('footer button').onclick = () => onClear();
  dialog.oncancel = (e) => {
    e.preventDefault();
    onClose();
  };
  const observer = new ResizeObserver(resize);

  function update(next) {
    if (!dialog.open) return;
    view = next;
    const { nav, pos } = view,
      dest = nav?.destination;
    if (dest && (dest.x !== selected?.x || dest.y !== selected?.y)) {
      const xs = [pos.x, dest.x],
        ys = [pos.y, dest.y];
      for (const p of nav.points || []) {
        xs.push(p.x);
        ys.push(p.y);
      }
      const left = Math.min(...xs),
        right = Math.max(...xs),
        bottom = Math.min(...ys),
        top = Math.max(...ys);
      scale = clamp(
        Math.min((w - 154) / Math.max(1, right - left), (h - 142) / Math.max(1, top - bottom)),
        minScale,
        minScale * 3.5
      );
      pan((left + right) / 2, (bottom + top) / 2);
      highlight();
    }
    selected = dest;
    for (const [p, row] of entries) {
      row.disabled = !!dest?.taxi;
      row.lastChild.textContent = metres(Math.hypot(p.x - pos.x, p.y - pos.y));
      row.setAttribute(
        'aria-pressed',
        String(!!dest && (p.name === dest.name || (p.x === dest.x && p.y === dest.y)))
      );
    }
    $('footer span').textContent = dest ? dest.name || 'Destino marcado' : 'Elegí un destino';
    const lastLeg = nav?.walkDistance > 6 ? metres(nav.walkDistance) + ' a pie' : '';
    const instructions =
      view.mode === 'drone'
        ? nav.mode === 'walk'
          ? 'Cerrá el mapa y pulsá C para volver a pie.'
          : 'Cerrá el mapa y pulsá C para conducir.'
        : 'Cerrá el mapa para seguir.';
    let unavailable = 'Sin ruta confirmada desde acá. Probá otro punto.';
    if (view.mode === 'car' && nav?.missingProjection === 'origin')
      unavailable = 'El GPS busca una posición válida. Recalculará la ruta al avanzar.';
    if (view.mode === 'car' && nav?.missingProjection === 'destination')
      unavailable = 'Sin acceso confirmado al destino en auto. Probá otro punto.';
    $('footer p').textContent = !dest
      ? 'Hacé clic en el mapa o elegí un lugar de la lista.'
      : nav.status === 'unreachable'
        ? unavailable
        : nav.status === 'arrived'
          ? lastLeg
            ? 'Tramo final · ' + lastLeg
            : 'Llegaste a destino.'
          : [metres(nav.remaining) + (nav.mode === 'walk' ? ' a pie' : ' en auto'), lastLeg, instructions]
              .filter(Boolean)
              .join(' · ');
    if (dest?.taxi)
      $('footer p').textContent = 'Viaje de taxi · Cerrá el mapa y pulsá K si querés cancelar el viaje.';
    $('footer button').hidden = !dest || !!dest.taxi;
    invalidate();
  }
  return {
    open(next) {
      base ??= buildTerrainLayer(ground);
      if (!dialog.open) dialog.showModal();
      resize();
      fit();
      observer.observe(canvas);
      selected = null;
      update(next);
    },
    update,
    close() {
      observer.disconnect();
      dialog.close();
      drag = null;
      highlight();
    },
  };
}
