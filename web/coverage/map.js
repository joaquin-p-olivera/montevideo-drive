'use strict';
const $ = (id) => document.getElementById(id);
const { metrics, buildings, roads, samples, size, version } = JSON.parse($('inventory').textContent);
const canvas = document.querySelector('canvas');
const info = document.querySelector('output');
const ctx = canvas.getContext('2d');
$('version').textContent = version;
if (location.protocol === 'file:') {
  $('game').href = 'https://joaquin-p-olivera.github.io/montevideo-drive/';
  $('save').hidden = true;
}

const layers = [
  ['Con intervención específica', '#46dcb0'],
  ['Sin intervención registrada', '#7891ab'],
  ['Pasan el filtro de color', '#ffbe4a'],
  ['Descartadas', '#f58898'],
  ['Nombre y sentido', '#73c7ff'],
  ['Sin nombre', '#e29277'],
  ['Nombre sin sentido confirmado', '#c5a6ff'],
  ['Frente PBR inferido', '#cc9eff'],
];
const items = [];
function addPath(item, id, layer, step) {
  const path = new Path2D(),
    a = item.xy;
  for (let i = 0; i < a.length; i += 2) {
    if (i === 0 || (step && i % step === 0)) path.moveTo(a[i] / 10, a[i + 1] / 10);
    else path.lineTo(a[i] / 10, a[i + 1] / 10);
  }
  items.push({ ...item, id, layer, path });
}
buildings.forEach((b, i) => addPath(b, i, b.panel ? 7 : b.source ? 0 : 1, 6));
roads.forEach((r, i) => addPath(r, i, !r.name ? 5 : r.direction === 'unknown' ? 6 : 4, 0));
for (const s of samples) items.push({ ...s, layer: s.accepted ? 2 : 3 });
const headings = ['Mallas de edificios', 'Muestras fotográficas', 'Tramos de tráfico'];
const checks = layers.map(([label, tone], i) => {
  if (i % 2 === 0 && i <= 4) {
    const title = document.createElement('h2');
    title.textContent = headings[i / 2] + ' · ' + [buildings, samples, roads][i / 2].length;
    $('legend').append(title);
  }
  const row = document.createElement('label');
  row.style.setProperty('--tone', tone);
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.checked = i !== 3;
  input.onchange = () => {
    select(null);
    draw();
  };
  const count = document.createElement('b');
  count.textContent = items.filter((a) => a.layer === i).length;
  row.append(input, label, count);
  if (i === 7) $('legend').querySelector('label').after(row);
  else $('legend').append(row);
  return input;
});

let width,
  height,
  unit,
  zoom = 1,
  x = 0,
  y = 0,
  selected;
const scale = () => zoom * unit;
const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
function resize() {
  width = canvas.clientWidth;
  height = canvas.clientHeight;
  const dpr = Math.min(devicePixelRatio, 2);
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  unit = Math.min(width / (size[0] + 30), height / (size[1] + 30));
  draw();
}
// Draw from the actual ordered polyline, including changes of tangent.
// Distances are screen pixels so arrows remain readable as zoom changes.
function drawDirection(road, s) {
  const a = road.xy;
  let next = 22;
  for (let i = 2; i < a.length; i += 2) {
    const dx = a[i] - a[i - 2],
      dy = a[i + 1] - a[i - 1],
      length = (Math.hypot(dx, dy) * s) / 10;
    if (length === 0) continue;
    for (; next < length; next += 85) {
      ctx.save();
      ctx.translate((a[i - 2] + (dx * next) / length) / 10, (a[i - 1] + (dy * next) / length) / 10);
      ctx.rotate(Math.atan2(dy, dx));
      ctx.scale(1 / s, 1 / s);
      ctx.beginPath();
      for (const dir of [1, -1]) {
        if (road.direction !== 'both' && (dir === 1) !== (road.direction === 'forward')) continue;
        ctx.moveTo(dir, -4);
        ctx.lineTo(dir * 6, 0);
        ctx.lineTo(dir, 4);
      }
      ctx.stroke();
      ctx.restore();
    }
    next -= length;
  }
}
function draw() {
  const s = scale();
  x = clamp(x, -size[0] / 2, size[0] / 2);
  y = clamp(y, -size[1] / 2, size[1] / 2);
  ctx.resetTransform();
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  ctx.scale(canvas.width / width, canvas.height / height);
  ctx.translate(width / 2, height / 2);
  ctx.scale(s, s);
  ctx.translate(-x, -y);
  ctx.lineWidth = 2 / s;
  ctx.lineJoin = 'round';
  for (const item of items) {
    const k = item.layer;
    if (!checks[k].checked) continue;
    const color = item === selected ? '#fff' : layers[k][1];
    if (k < 2 || k === 7) {
      ctx.fillStyle = color;
      ctx.globalAlpha = k === 1 && item !== selected ? 0.61 : 1;
      ctx.fill(item.path);
      ctx.globalAlpha = 1;
    } else if (k >= 4) {
      ctx.strokeStyle = color;
      ctx.stroke(item.path);
      if (k === 4 && zoom >= 2) drawDirection(item, s);
    } else {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(item.x, item.y, clamp(3 * s, 3, 6) / s, 0, 2 * Math.PI);
      ctx.fill();
    }
  }
  ctx.restore();
  const metres =
    [1, 2, 5, 10, 20, 50, 100, 200].filter((n) => n * s < Math.min(105, width * 0.24)).pop() || 1;
  $('scale').style.width = metres * s + 'px';
  $('scale').textContent = metres + ' m';
}
function select(item) {
  selected = item;
  if (!item) {
    info.textContent = 'Seleccioná una malla, una muestra o una calle. Arrastrá para recorrer el mapa.';
    return;
  }
  const title = document.createElement('strong');
  let detail;
  if (item.layer < 2 || item.layer === 7) {
    title.textContent = 'Malla ' + item.id + ' · ' + item.height.toFixed(1) + ' m';
    detail = item.panel
      ? 'Frente inferido en Alta y Ultra' +
        (item.panel.footprint == null ? ' · Geometría LiDAR' : ' · Huella ' + item.panel.footprint) +
        (item.panel.access ? ' · Acceso municipal' : '') +
        ' · Aberturas sin verificar'
      : item.source
        ? item.source + ' · Intervención parcial'
        : 'Sin intervención registrada en los módulos de Solano y Rambla.';
  } else if (item.layer < 4) {
    title.textContent = 'Huella ' + item.id + ' · Padrón ' + (item.padron ?? 'sin dato');
    detail = item.photos + ' fotos · ' + (item.accepted ? 'Pasa el filtro de color' : 'Color descartado');
  } else {
    title.textContent = 'Tramo ' + item.id + ' · ' + (item.name || 'Sin nombre');
    const direction = {
      both: 'Doble sentido',
      forward: 'Flechada',
      reverse: 'Flechada',
      unknown: 'Sentido pendiente',
    };
    detail =
      item.speedKmh +
      ' km/h' +
      (item.speedSource === 'default' ? ' por defecto' : '') +
      ' · ' +
      direction[item.direction] +
      (item.osmWays ? ' · OSM ' + item.osmWays.join(', ') : '');
  }
  info.replaceChildren(title, detail);
}
function pick(a, b) {
  const u = x + (a - width / 2) / scale(),
    v = y + (b - height / 2) / scale();
  ctx.lineWidth = 10 / scale();
  const hit = items.findLast((item) => {
    if (!checks[item.layer].checked) return false;
    if (item.layer < 2 || item.layer === 7) return ctx.isPointInPath(item.path, u, v);
    if (item.layer >= 4) return ctx.isPointInStroke(item.path, u, v);
    return Math.hypot(u - item.x, v - item.y) < 7 / scale();
  });
  select(hit);
  draw();
}
function magnify(factor, a = width / 2, b = height / 2) {
  const old = scale();
  zoom = clamp(zoom * factor, 1, 35);
  x += (a - width / 2) * (1 / old - 1 / scale());
  y += (b - height / 2) * (1 / old - 1 / scale());
  draw();
}
$('toggle').onclick = () => {
  $('toggle').setAttribute('aria-expanded', String($('layers').classList.toggle('open')));
};
$('all').onclick = () => {
  x = y = 0;
  zoom = 1;
  select(null);
  draw();
};
$('focus').onclick = () => {
  x = -68;
  y = -156;
  zoom = 5;
  select(null);
  draw();
};
$('plus').onclick = () => magnify(1.5);
$('minus').onclick = () => magnify(1 / 1.5);
canvas.onwheel = (e) => {
  e.preventDefault();
  magnify(e.deltaY > 0 ? 0.8 : 1.25, e.offsetX, e.offsetY);
};
canvas.onkeydown = (e) => {
  const shift = 55 / scale();
  if (e.key === 'ArrowLeft') x -= shift;
  else if (e.key === 'ArrowRight') x += shift;
  else if (e.key === 'ArrowUp') y -= shift;
  else if (e.key === 'ArrowDown') y += shift;
  else if (e.key === '+' || e.key === '=') return magnify(1.5);
  else if (e.key === '-') return magnify(1 / 1.5);
  else return;
  e.preventDefault();
  draw();
};
const pointers = new Map();
let tap;
canvas.onpointerdown = (e) => {
  if ($('layers').classList.contains('open')) {
    $('toggle').click();
    return;
  }
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, [e.offsetX, e.offsetY]);
  tap = pointers.size === 1 ? [e.offsetX, e.offsetY] : null;
};
canvas.onpointermove = (e) => {
  const old = pointers.get(e.pointerId);
  if (!old) return;
  const a = e.offsetX,
    b = e.offsetY;
  pointers.set(e.pointerId, [a, b]);
  if (tap && Math.hypot(a - tap[0], b - tap[1]) > 5) tap = null;
  if (pointers.size === 2) {
    const other = [...pointers.keys()].find((id) => id !== e.pointerId);
    const [u, v] = pointers.get(other);
    magnify(Math.hypot(a - u, b - v) / Math.max(1, Math.hypot(old[0] - u, old[1] - v)), u, v);
  } else {
    x -= (a - old[0]) / scale();
    y -= (b - old[1]) / scale();
    draw();
  }
};
canvas.onpointerup = (e) => {
  if (pointers.delete(e.pointerId) && tap) pick(e.offsetX, e.offsetY);
  tap = null;
};
canvas.onpointercancel = (e) => {
  pointers.delete(e.pointerId);
  tap = null;
};
select(null);
new ResizeObserver(resize).observe(canvas);

// Totals describe the complete export, independently of zoom and filters.
const countFormat = new Intl.NumberFormat('es-UY');
const percentFormat = new Intl.NumberFormat('es-UY', { style: 'percent', maximumFractionDigits: 1 });
for (const [label, pending, total] of metrics) {
  const row = document.createElement('div');
  const count = document.createElement('b');
  const percent = document.createElement('span');
  count.textContent = countFormat.format(pending) + ' de ' + countFormat.format(total);
  percent.textContent = total ? percentFormat.format(pending / total) : 'Sin datos';
  row.append(label, document.createElement('br'), count, percent);
  $('metrics').append(row);
}
