import { recording, snapshot } from './diagnostics.js';
import { cadence } from './cadence.js';
import { route } from './stress.js';

// Test mode only. Keep the same 520 simulation ticks on slow and fast
// devices. A missed deadline extends the run, never skips part of the turn.
export async function driveReview(
  sim,
  settings,
  ticks = 520,
  next = () => new Promise((resolve) => requestAnimationFrame(resolve))
) {
  const { engine } = sim;
  const { cap, level } = settings.session;
  const stride = cap === 60 ? 1 : 2;
  if (![30, 60].includes(cap) || !Number.isInteger(ticks) || ticks < stride || ticks > 520 || ticks % stride)
    throw Error('Invalid route length or cadence');
  let interrupted = false;
  const stop = () => {
    interrupted = true;
  };
  const limiter = cadence();
  const follow = route(sim);
  document.addEventListener('visibilitychange', stop);
  window.addEventListener('resize', stop);
  let run;
  try {
    sim.reset(level);
    follow(0);
    await sim.ready();
    await engine.present();
    const initial = snapshot(sim, settings);
    const peak = { residentSectorBytes: initial.residentSectorBytes, jsHeapBytes: initial.jsHeapBytes };
    run = recording(engine, cap, Infinity);
    let timing;
    for (let tick = 0; tick <= ticks; tick += stride) {
      let now;
      do {
        now = await next();
        if (document.hidden || interrupted) throw Error('Interrupted measurement');
      } while (!limiter.ready(now, cap));
      const start = performance.now();
      follow(tick / 60);
      engine.draw();
      timing = run.sample(now, performance.now() - start, tick === ticks);
      if (tick % 30 === 0 || tick === ticks) {
        const state = snapshot(sim, settings);
        for (const key of Object.keys(peak))
          if (state[key] != null) peak[key] = Math.max(peak[key] ?? 0, state[key]);
      }
    }
    return {
      version: 1,
      route: 'rivera',
      ticks,
      initial,
      final: snapshot(sim, settings),
      sampledPeak: peak,
      ...timing,
    };
  } finally {
    run?.stop();
    document.removeEventListener('visibilitychange', stop);
    window.removeEventListener('resize', stop);
  }
}

export function reviewButton(sim, settings) {
  const button = document.getElementById('start');
  const status = document.getElementById('status');
  const loading = document.getElementById('loading');
  const download = document.getElementById('download');
  button.textContent = 'Medir recorrido';
  status.textContent = 'Rivera · Recorrido automático · Mantené esta pestaña visible';
  button.after(download);
  button.onclick = async () => {
    if (download.href) URL.revokeObjectURL(download.href);
    download.hidden = true;
    button.disabled = true;
    loading.style.display = 'none';
    try {
      const report = await driveReview(sim, settings);
      const data = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
      download.href = URL.createObjectURL(data);
      download.download = 'buceo-rivera.json';
      download.hidden = false;
      status.textContent =
        report.fps.toFixed(1) +
        ' FPS · p95 ' +
        report.frameMs.p95.toFixed(1) +
        ' ms · ' +
        report.final.width +
        ' × ' +
        report.final.height;
    } catch (error) {
      status.textContent = 'Medición interrumpida. Mantené la pestaña visible y sin redimensionar.';
      console.warn(error);
    } finally {
      loading.style.display = '';
      button.disabled = false;
      button.textContent = 'Repetir recorrido';
    }
  };
}
