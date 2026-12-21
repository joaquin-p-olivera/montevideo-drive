// Measure browser presentation cadence. A requestAnimationFrame interval
// includes scheduling, compositing and vsync, not just GPU execution time.
export function summarize(intervals) {
  const sorted = intervals.slice().sort((a, b) => a - b);
  if (!sorted.length || sorted.some((i) => !Number.isFinite(i) || i <= 0))
    throw Error('Muestra de tiempo insuficiente');
  const quantile = (q) => +sorted[Math.ceil(sorted.length * q) - 1].toFixed(2);
  const ms = intervals.reduce((a, b) => a + b, 0);
  return {
    frames: intervals.length,
    durationMs: Math.round(ms),
    fps: +((1000 * intervals.length) / ms).toFixed(1),
    p50Ms: quantile(0.5),
    p95Ms: quantile(0.95),
  };
}

export async function measure(engine, pose, config, progress, signal) {
  const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
  const viewport = () => [innerWidth, innerHeight, devicePixelRatio].join('/');
  const initial = viewport();
  const check = () => {
    if (signal.aborted || document.hidden || initial !== viewport())
      throw Error('Medición interrumpida. Mantené la ventana visible y del mismo tamaño.');
  };
  // One second to warm up. Same time-based orbit on all devices.
  const intervals = [],
    calls = [];
  const warm = await frame();
  let t;
  do {
    check();
    engine.setPose(pose(0, -1.2));
    engine.draw();
    t = await frame();
  } while (t - warm < 1000);
  const start = t;
  while (t - start < 8000) {
    check();
    const u = (t - start) / 8000;
    engine.setPose(pose(0, -1.2 * Math.cos(2 * Math.PI * u)));
    engine.draw();
    calls.push(engine.calls());
    progress(Math.ceil(8 - 8 * u));
    const next = await frame();
    if (next > t) intervals.push(next - t);
    t = next;
  }
  check();
  const { width, height, webgpu } = engine.stats();
  return {
    ...config,
    engine: engine.name,
    webgpu,
    width,
    height,
    userAgent: navigator.userAgent,
    date: new Date().toISOString(),
    route: 'Rivera 2.4 m out and back',
    ...summarize(intervals),
    drawCallsMean: Math.round(calls.reduce((a, b) => a + b, 0) / calls.length),
    intervalsMs: intervals,
  };
}

export function results(driving = false, integral = false) {
  const key = integral ? 'buceo-integral' : driving ? 'rivera-buceo-v3' : 'rivera-lab-measurements-v2';
  let records = [];
  try {
    records = JSON.parse(localStorage.getItem(key) || '[]');
  } catch {
    /* Private mode. */
  }
  if (!Array.isArray(records)) records = [];
  const panel = document.querySelector('#report');
  if (driving) {
    panel.querySelector('h2').textContent = 'Buceo · Recorrido de conducción';
    panel.querySelector('th').textContent = 'Carga';
    panel
      .querySelector('thead tr')
      .insertAdjacentHTML('beforeend', '<th>CPU P50 / P95</th><th>GPU P50 / P95</th>');
    const [a, b] = panel.querySelectorAll('p');
    a.textContent =
      'Tiempos en ms. CPU mide el tiempo de simulación y envío desde JavaScript. GPU usa las muestras de WebGPU disponibles. Un guion indica que no hubo datos del adaptador.';
    b.textContent =
      'Cada nivel reinicia el mismo recorrido con más tráfico, peatones y distancia visible. Se muestran las últimas 6 mediciones y se exportan hasta 12. El JSON incluye los datos del navegador.';
  }
  if (integral) {
    panel.querySelector('h2').textContent = 'Buceo · Prueba integral';
    panel.querySelector('thead tr').insertAdjacentHTML('beforeend', '<th>Máx. ms</th><th>&gt;50 ms</th>');
    const [a, b] = panel.querySelectorAll('p');
    a.textContent =
      'Tiempos en ms. CPU mide simulación y envío. GPU muestra las muestras disponibles del adaptador. Un guion indica que no hubo datos.';
    b.textContent =
      'El asterisco marca una prueba completa que no alcanzó los 100 m en alguna vuelta. El JSON guarda hasta 12 resultados, incluidos los de pruebas anteriores.';
  }
  function display() {
    const list = panel.querySelector('tbody');
    list.replaceChildren();
    for (const item of records.slice(integral ? -12 : -6).reverse()) {
      const tr = list.insertRow();
      const look = [
        item.wet ? 'Mojado' : 'Seco',
        item.ssr ? 'SSR' : '',
        item.planar ? 'Plano' : '',
        item.graded ? 'Color' : '',
      ]
        .filter(Boolean)
        .join(' · ');
      const values = [
        driving ? item.load : item.engine,
        look,
        item.width + '×' + item.height,
        item.frames,
        item.fps,
        item.p50Ms,
        item.p95Ms,
        item.drawCallsMean,
      ];
      if (driving)
        for (const sample of [item.cpu, item.gpu])
          values.push(sample ? sample.p50Ms + ' / ' + sample.p95Ms : '—');
      if (integral) {
        values.push(item.maxMs ?? '—', item.over50Ms ?? '—');
        if (item.comparison) values[0] = item.comparison;
        else if (item.population) values[0] += ' · ' + item.cars + ' autos / ' + item.people + ' peatones';
        if (item.targetFps) values[0] += ' · ' + item.targetFps + ' FPS';
        if (item.fixed && !item.completed) values[0] += ' *';
        values[1] = (item.night ? 'Noche · ' : 'Día · ') + look;
      }
      for (const value of values) tr.insertCell().textContent = value;
    }
    panel.showModal();
  }
  const history = document.querySelector('#history');
  history.hidden = !records.length;
  history.onclick = display;
  panel.querySelector('button').onclick = () => {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(records, null, 2)], { type: 'application/json' })
    );
    const a = document.createElement('a');
    a.href = url;
    a.download = integral ? 'buceo-integral.json' : driving ? 'buceo-v3.json' : 'rivera-mediciones.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };
  return (row) => {
    records = records.concat(row).slice(-12);
    try {
      localStorage.setItem(key, JSON.stringify(records));
    } catch {
      /* Download remains available. */
    }
    history.hidden = false;
    display();
  };
}
