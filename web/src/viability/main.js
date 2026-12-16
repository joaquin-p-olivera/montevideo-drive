import {createScene} from './scene.js';
import {benchmark} from './benchmark.mjs';
import {sceneBudget} from './memory.mjs';

const $ = selector => document.querySelector(selector);
const names = {webgl:'WebGL 2', webgpu:'WebGPU'};
const metrics = [
  ['FPS medios','fps'], ['p95 (ms)','p95Ms'], ['Máximo (ms)','maxMs'],
  ['Cuadros >35 ms (%)','over35Pct'], ['Tirones ≥70 ms','stalls70'],
];
const status = message => $('#status').textContent = message;
const start = $('#start'), cancel = $('#cancel'), copy = $('#copy'), order = $('#order');
const number = (n,d=1) => n.toLocaleString('es-UY',{maximumFractionDigits:d});
let report, controller;
function results() {
  $('tbody').replaceChildren();
  for (const [label,key] of metrics) {
    const row = $('tbody').insertRow();
    const th = document.createElement('th');
    th.scope = 'row';
    th.textContent = label;
    row.append(th);
    for (const backend of Object.keys(names)) {
      const value = report[backend]?.[key];
      row.insertCell().textContent = value == null ? '—' : number(value);
    }
  }
}

function reset() {
  report = {prueba:'Buceo S12 · 1280×720 · intervalos RAF',primero:names[order.value]};
  results();
  $('textarea').hidden = true;
  $('#inventory').textContent = '';
  $('progress').value = 0;
  copy.disabled = true;
  copy.textContent = 'Copiar resultados';
}
function checkVisible() {
  if (document.hidden) controller?.abort(new DOMException('Se ocultó la pestaña.', 'AbortError'));
}
cancel.onclick = () => controller.abort();
start.onclick = async () => {
  if (controller) return;
  reset();
  controller = new AbortController();
  const {signal} = controller;
  start.hidden = true;
  cancel.hidden = false;
  order.disabled = true;
  document.addEventListener('visibilitychange',checkVisible);
  const backends = Object.keys(names);
  if (order.value === 'webgpu') backends.reverse();
  const failures = [];
  try {
    for (const [i,backend] of backends.entries()) {
      const canvas = document.createElement('canvas');
      canvas.width = 1280;
      canvas.height = 720;
      const name = names[backend];
      status('Cargando ' + name + '…');
      let trial;
      const progress = val => { $('progress').value = (i + val) / 2; };
      try {
        trial = await createScene({canvas,backend,onProgress:f=>progress(f*.1)});
        if (signal.aborted) break;
        const stats = sceneBudget(trial.scene);
        const mib = n => number(n / 1048576) + ' MiB';
        report[backend] = {escena:stats};
        $('#inventory').textContent = 'Escena completa · ' + number(stats.triangles) +
          ' triángulos. Estimación de geometría ' + mib(stats.geometryBytes) +
          ' y texturas ' + mib(stats.textureBytes) + '.';
        $('#view').replaceChildren(canvas);
        canvas.addEventListener('webglcontextlost', () => controller?.abort(), {signal});
        status('Pasada ' + (i+1) + ' de 2 · ' + name + ' · Solano López');
        const statsTime = await benchmark({render:trial.render, signal, onProgress:f=>progress(.1+.9*f)});
        Object.assign(report[backend], statsTime);
        results();
      } catch (err) {
        if (signal.aborted || err.name === 'AbortError') break;
        console.warn(name,err);
        failures.push(name);
        report[backend] = {error:'No se pudo completar la prueba'};
      } finally {
        if (trial) await trial.dispose();
      }
    }
    $('progress').value = signal.aborted ? 0 : 1;
    status(signal.aborted ? 'Prueba interrumpida. Repetí con la pestaña visible.' :
      failures.length ? 'Sin medición de ' + failures.join(' ni ') + '. Revisá la compatibilidad del navegador.' :
      'Comparación completa. Podés copiar los resultados o invertir el orden.');
  } catch (err) {
    console.warn(err);
    status('Prueba interrumpida. Volvé a intentarlo.');
  } finally {
    document.removeEventListener('visibilitychange',checkVisible);
    controller.abort();
    controller = null;
    copy.disabled = !report.webgl?.frames && !report.webgpu?.frames;
    order.disabled = false;
    start.hidden = false;
    start.textContent = 'Repetir';
    cancel.hidden = true;
  }
};
copy.onclick = async () => {
  const json = JSON.stringify(report,(_,v)=> typeof v==='number' ? +v.toFixed(2) : v,2);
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
status('Listo para comparar. Cada pasada incluye 3 segundos de preparación.');
