const el = (id) => document.getElementById(id);
const mib = (n) => (n / 1048576).toFixed(1) + ' MiB';
const km = (m) => (m / 1000).toFixed(2).replace('.', ',') + ' km';

// Cache only resident road surfaces, in tile-local metres. No map service.
function streets(group) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#536778';
  const geometry = group.getObjectByName('road')?.geometry;
  if (!geometry) return canvas;
  const p = geometry.attributes.position.array,
    index = geometry.index.array;
  ctx.beginPath();
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i] * 3,
      b = index[i + 1] * 3,
      c = index[i + 2] * 3;
    ctx.moveTo(p[a], p[a + 2] + 256);
    ctx.lineTo(p[b], p[b + 2] + 256);
    ctx.lineTo(p[c], p[c + 2] + 256);
    ctx.closePath();
  }
  ctx.fill();
  return canvas;
}

export function dashboard(route, stage) {
  const map = el('map').getContext('2d'),
    tiles = new Map();
  const trace = new Path2D();
  const [ox, oy] = route.points[0];
  for (const [x, y] of route.points) trace.lineTo(x - ox, oy - y);
  el('toggle').onclick = () => {
    el('stats').hidden = !el('stats').hidden;
    el('toggle').blur();
  };
  function navigation(east, north, heading, progress, activeRoute) {
    map.setTransform(2, 0, 0, 2, 0, 0);
    map.fillStyle = '#182d39';
    map.fillRect(0, 0, 254, 145);
    map.translate(127, 103);
    map.save();
    map.rotate(heading - Math.PI / 2);
    map.scale(0.82, 0.82);
    for (const { canvas, x, y } of tiles.values()) map.drawImage(canvas, x - east, north - y - 256);
    map.translate(ox - east, north - oy);
    map.lineCap = 'round';
    map.lineJoin = 'round';
    map.strokeStyle = '#101f2e';
    map.lineWidth = 9;
    map.stroke(trace);
    map.strokeStyle = '#ffcc4b';
    map.lineWidth = 5;
    map.stroke(trace);
    map.restore();
    map.beginPath();
    map.moveTo(0, -12);
    map.lineTo(-8, 8);
    map.lineTo(0, 5);
    map.lineTo(8, 8);
    map.closePath();
    map.lineWidth = 2;
    map.strokeStyle = '#0d1620';
    map.stroke();
    map.fillStyle = 'white';
    map.fill();
    const turn = activeRoute.turn(progress);
    const label = { left: '← Izquierda', right: '→ Derecha', finish: 'Llegada' }[turn.direction];
    el('turn').textContent = label + ' · ' + Math.round(turn.distance) + ' m';
    el('progress').style.width = (100 * progress) / activeRoute.length + '%';
    el('nav').hidden = false;
  }
  let next = 0;
  return {
    attach(group, { layer, tile }) {
      if (layer === 'streets')
        tiles.set(group, { canvas: streets(group), x: tile.origin[0], y: tile.origin[1] });
    },
    detach(group) {
      tiles.delete(group);
    },
    update({
      east,
      north,
      heading,
      speed,
      progress,
      state,
      blocked,
      metrics,
      physics,
      guided,
      started,
      route,
      lap,
      endurance,
      finished,
    }) {
      const now = performance.now();
      if (now < next && !finished) return;
      next = now + 100;
      navigation(east, north, heading, progress, route);
      el('speed').textContent = Math.round(speed);
      const m = metrics.snapshot();
      el('fps').textContent = m.frames ? m.fps.toFixed(0) + ' FPS' : '30 FPS máx.';
      const failed = Object.keys(state.errors).length;
      el('retry').hidden = !failed;
      el('timer').hidden = !endurance;
      if (endurance) {
        const left = Math.max(0, Math.ceil(900 - m.seconds));
        el('timer').textContent = finished
          ? 'Medición terminada · 15 min'
          : 'Tramo ' +
            lap +
            ' · ' +
            (lap % 2 ? 'Ida' : 'Vuelta') +
            ' · ' +
            Math.floor(left / 60) +
            '∶' +
            String(left % 60).padStart(2, '0') +
            ' restantes';
      }
      const notice = finished
        ? 'Prueba completa · Descargá el CSV'
        : failed
          ? 'Error de carga · Reintentá para continuar'
          : blocked
            ? 'Esperando el sector o fuera del mapa · R para volver'
            : !endurance && progress >= route.length - 1
              ? 'Llegaste · Descargá el CSV o pulsá R para repetir'
              : started && !guided && route.project(east, north).distance > 20
                ? 'Fuera de la ruta · R para volver'
                : '';
      el('notice').hidden = !notice;
      el('notice').textContent = notice;
      const ms = (n) => (n == null ? 's/d' : n.toFixed(1));
      el('stats').textContent = [
        (guided ? 'Guía' : physics === 'rapier' ? 'Rapier' : 'Física JS') +
          '   ' +
          km(progress) +
          ' / ' +
          km(route.length),
        'Sector             ' + state.owner,
        'Resolución         ' + m.width + ' × ' + m.height,
        'CPU / GPU ms       ' + ms(m.cpuMs) + ' / ' + ms(m.gpuMs),
        'GPU color/sombras  ' + ms(m.gpuColorMs),
        'GPU GTAO           ' + ms(m.gpuAoMs),
        'GPU luz y rebotes  ' + ms(m.gpuLightMs),
        'Dibujos            ' + m.draws,
        'Triángulos         ' + m.triangles?.toLocaleString('es-UY'),
        'Pico decodif. ms   ' + ms(m.peakDecodeMs),
        'Pico de montaje    ' + ms(m.peakMountMs) + ' ms',
        'Sectores activos   ' + state.active.length + ' / 16',
        'Cruces completos   ' + m.readyCrossings + ' / ' + m.crossings,
        'Conducción lista   ' + m.driveReadyCrossings + ' / ' + m.crossings,
        'Bloqueos           ' + m.blocks + ' · ' + m.blockedMs + ' ms',
        'Cuadro p95         ' + m.p95Ms + ' ms',
        'Cuadros ≥ 70 ms    ' + m.stalls70,
        'GLB recibidos      ' + m.downloads,
        'Capas liberadas    ' + m.disposed,
        'Geometría y text.  ' + mib(state.memory.bytes),
        'Pico de capas      ' + mib(m.peakMemoryBytes),
      ].join('\n');
    },
    exportCSV(text) {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
      a.download = 'montevideo-drive-' + stage.toLowerCase() + '.csv';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      el('csv').blur();
    },
  };
}
