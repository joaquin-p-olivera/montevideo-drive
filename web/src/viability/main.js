import { createScene } from './scene.js';
import { benchmark } from './benchmark.mjs';
import { sceneBudget } from './memory.mjs';
import { gpuTime } from './gpu-time.mjs';
import { stages, plan } from './stages.mjs';

const $ = (selector) => document.querySelector(selector);
const names = { webgl: 'WebGL 2', webgpu: 'WebGPU' };
const mode = $('#mode'),
  order = $('#order'),
  start = $('#start'),
  cancel = $('#cancel'),
  copy = $('#copy');
const number = (n) => (n == null ? '—' : n.toLocaleString('es-UY', { maximumFractionDigits: 1 }));
const mib = (bytes) => number(bytes / 1048576) + ' MiB';
const status = (message) => ($('#status').textContent = message);
let controller, report;
for (const [id, label, goal] of stages) {
  mode.add(new Option(id + ' · ' + label + ' · meta ' + goal + ' FPS', id));
}

function configure() {
  const long = mode.value === 'long';
  order.setAttribute('aria-label', long ? 'Motor para la prueba' : 'Orden de motores');
  const first = order.value || 'webgl';
  order.replaceChildren(
    ...Object.entries(names).map(([key, name]) => new Option(name + (long ? '' : ' primero'), key))
  );
  order.value = first;
  start.textContent = long ? 'Iniciar' : 'Comparar';
  const duration = long
    ? '30 vueltas seguidas de la etapa F en un motor · 15 min'
    : mode.value === 'all'
      ? '12 pasadas de 33 s · 6 min 36 s'
      : 'Dos pasadas de 33 s · 1 min 6 s';
  status(duration + ', más la carga de recursos.');
}
mode.onchange = configure;
configure();

function results(current) {
  const body = $('tbody');
  body.replaceChildren();
  for (const [stage, label] of stages) {
    const row = body.insertRow();
    if (current === stage) row.className = 'current';
    const th = document.createElement('th');
    th.scope = 'row';
    th.textContent = stage + ' · ' + label;
    row.append(th);
    for (const key of Object.keys(names)) {
      const result = report.results[stage]?.[key];
      for (const metric of ['fps', 'p95Ms']) {
        row.insertCell().textContent = result?.error ? 'N/D' : number(result?.[metric]);
      }
    }
  }
}

function reset() {
  report = { test: 'Buceo S13', resolution: [1280, 720], mode: mode.value, first: order.value, results: {} };
  $('textarea').hidden = true;
  $('#inventory').textContent = $('#details').textContent = $('#count').textContent = '';
  $('progress').value = 0;
  copy.disabled = true;
  copy.textContent = 'Copiar resultados';
  results();
}
function interrupt() {
  if (document.hidden) controller?.abort();
}
async function run({ backend, stage, laps }, signal, progress) {
  const canvas = document.createElement('canvas');
  canvas.width = 1280;
  canvas.height = 720;
  const trial = await createScene({ canvas, backend, stage, signal, onProgress: (f) => progress(f * 0.08) });
  const gpu = gpuTime(trial.renderer, backend);
  try {
    signal.throwIfAborted();
    $('#view').replaceChildren(canvas);
    const lost = () => controller?.abort();
    canvas.addEventListener('webglcontextlost', lost, { signal });
    if (backend === 'webgpu') trial.renderer.onDeviceLost = lost;
    const stats = sceneBudget(trial.scene);
    $('#inventory').textContent =
      number(stats.triangles) +
      ' triángulos de escena · Geometría ' +
      mib(stats.geometryBytes) +
      ' · Texturas ' +
      mib(stats.textureBytes) +
      ' (estimación)';
    const timings = await benchmark({
      render: trial.render,
      signal,
      laps,
      gpu,
      onProgress: (f) => progress(0.08 + 0.92 * f),
      onLap: () => ({
        sectors: trial.stats(),
        geometries: trial.renderer.info.memory.geometries,
        textures: trial.renderer.info.memory.textures,
      }),
    });
    canvas.removeEventListener('webglcontextlost', lost);
    return { ...timings, gpu: await gpu.result(), scene: stats, sectors: trial.stats() };
  } finally {
    gpu.dispose();
    if (backend === 'webgpu') trial.renderer.onDeviceLost = () => {};
    await trial.dispose();
  }
}
cancel.onclick = () => controller?.abort();
start.onclick = async () => {
  if (controller) return;
  reset();
  controller = new AbortController();
  const { signal } = controller;
  start.hidden = order.disabled = mode.disabled = true;
  cancel.hidden = false;
  document.addEventListener('visibilitychange', interrupt);
  const tasks = plan(mode.value, order.value);
  let completed = 0,
    failed = 0;
  try {
    for (const [i, task] of tasks.entries()) {
      const { stage, backend } = task;
      const target = (report.results[stage] ??= {});
      const label = stage + ' · ' + names[backend];
      results(stage);
      status('Pasada ' + (i + 1) + ' de ' + tasks.length + ' · ' + label);
      try {
        const data = await run(task, signal, (f) => {
          $('progress').value = (i + f) / tasks.length;
        });
        target[backend] = data;
        completed++;
        const gpu = data.gpu.samples ? 'GPU p95 ' + number(data.gpu.p95Ms) + ' ms' : 'GPU sin medición';
        const trend = data.laps
          ? ' · FPS de la primera y última vuelta ' +
            number(data.laps[0].fps) +
            ' → ' +
            number(data.laps.at(-1).fps)
          : '';
        $('#details').textContent =
          label +
          ' · ' +
          gpu +
          ' · ' +
          data.stalls70 +
          ' tirones ≥70 ms · Máximo ' +
          number(data.maxMs) +
          ' ms' +
          trend;
      } catch (err) {
        if (signal.aborted || err.name === 'AbortError') {
          controller.abort();
          break;
        }
        console.warn(label, err);
        target[backend] = { error: 'Sin medición' };
        failed++;
      }
      $('#count').textContent = completed + ' de ' + tasks.length + ' medidas';
      results();
    }
    report.interrupted = signal.aborted;
    if (!signal.aborted) $('progress').value = 1;
    status(
      signal.aborted
        ? 'Prueba interrumpida. Se conservan las pasadas completas.'
        : failed
          ? 'N/D indica pasadas sin medición. Revisá la compatibilidad del navegador.'
          : 'Prueba completa. Copiá los resultados antes de repetir.'
    );
  } finally {
    document.removeEventListener('visibilitychange', interrupt);
    controller.abort();
    controller = null;
    copy.disabled = completed === 0;
    order.disabled = mode.disabled = start.hidden = false;
    cancel.hidden = true;
    start.textContent = 'Repetir';
    results();
  }
};
copy.onclick = async () => {
  const json = JSON.stringify(report, (_, v) => (typeof v === 'number' ? +v.toFixed(2) : v), 2);
  try {
    await navigator.clipboard.writeText(json);
    copy.textContent = 'Resultados copiados';
  } catch {
    const area = $('textarea');
    area.value = json;
    area.hidden = false;
    area.select();
    copy.textContent = 'Copiá con ⌘C o Ctrl+C';
  }
};
reset();
start.disabled = false;
