import { profile, validateRun, compareRuns } from './s18-compare.mjs';
import { trends } from './s18-trends.mjs';

const inputs = [...document.querySelectorAll('input')];
const runs = document.querySelector('#runs');
const summary = document.querySelector('#summary');
const error = document.querySelector('#error');
const number = new Intl.NumberFormat('es-UY', { maximumFractionDigits: 2 });
const label = (value) => (Number.isFinite(value) ? number.format(value) : 's/d');

function add(container, tag, text = '') {
  const node = document.createElement(tag);
  node.textContent = text;
  container.append(node);
  return node;
}

function show(report, index) {
  const card = document.createElement('article');

  const misses = report.minutes.filter((m) => m.fps < 29.5 || m.frameMs.p95 > 35);
  add(card, 'small', (index ? 'SEGUNDA' : 'PRIMERA') + ' PASADA');
  add(card, 'h2', profile(report));
  add(card, 'div', label(report.fps) + ' FPS · p95 de ' + label(report.frameMs.p95) + ' ms');
  const pass = report.meetsTarget && !misses.length && report.fps >= 29.5 && report.frameMs.p95 <= 35;
  add(card, 'strong', pass ? 'Objetivo alcanzado en el ensayo' : 'Revisar el ensayo').className = pass
    ? ''
    : 'warn';
  add(
    card,
    'p',
    'CPU y envío p95 de ' +
      label(report.simulationAndSubmitMs?.p95) +
      ' ms · GPU p95 de ' +
      label(report.gpuMs?.p95) +
      ' ms'
  );
  for (const message of trends(report)) add(card, 'p', message);
  const table = add(card, 'table');
  add(table, 'caption', misses.length + ' de 15 minutos fuera de objetivo');
  const header = add(add(table, 'thead'), 'tr');
  for (const title of ['Min', 'FPS', 'p95 (ms)', 'Máx. (ms)']) add(header, 'th', title);
  const body = add(table, 'tbody');
  report.minutes.forEach((minute, i) => {
    const row = add(body, 'tr');
    const bad = misses.includes(minute);
    if (bad) row.className = 'warn';
    add(row, 'th', String(i + 1) + (bad ? ' ⚠' : ''));
    for (const value of [minute.fps, minute.frameMs.p95, minute.frameMs.max]) add(row, 'td', label(value));
  });
  return card;
}

let version = 0;
async function load() {
  const request = ++version;
  runs.replaceChildren();
  summary.textContent = error.textContent = '';
  const reports = [];
  const messages = [];
  for (const [index, input] of inputs.entries()) {
    const file = input.files[0];
    if (!file) continue;
    try {
      if (file.size > 16 * 1024 * 1024) throw Error('El archivo supera 16 MiB.');
      const text = await file.text();
      if (request !== version) return;
      const report = validateRun(JSON.parse(text));
      runs.append(show(report, index));
      reports.push(report);
    } catch (e) {
      messages.push(
        'Pasada ' + (index + 1) + ' · ' + (e instanceof SyntaxError ? 'JSON ilegible.' : e.message)
      );
    }
  }
  if (reports.length === 2) {
    try {
      summary.textContent = compareRuns(...reports);
    } catch (e) {
      messages.push('No se pueden comparar. ' + e.message);
    }
  }
  error.textContent = messages.join('\n');
}
for (const input of inputs) input.addEventListener('change', load);
