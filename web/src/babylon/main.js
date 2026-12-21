import { measure, results } from './measurement.js';
import { district } from './district.js';
import { babylon } from './engine.js';
import { three } from './reference.js';
import { shot, poses } from './look.js';

const $ = (query) => document.querySelector(query);
const params = new URLSearchParams(location.search);
const reference = params.get('renderer') === 'three';
const enhanced = params.get('renderer') === 'v2';
let planar = params.get('plane') !== '0';
let graded = params.get('grade') !== '0';
const test = params.has('test');
const clamp = (x, a, b) => Math.max(a, Math.min(x, b));
const number = (key, min, max, fallback = 0) => clamp(Number(params.get(key) ?? fallback) || 0, min, max);
let index = Math.trunc(number('i', 0, poses.length - 1)),
  travel = number('t', -1.5, 1.5);
let busy = false;
let wet = params.get('wet') !== '0',
  ssr = params.get('ssr') !== '0',
  playing = false;
let yaw = number('yaw', -Math.PI, Math.PI),
  zoom = number('zoom', 0.7, 1.5, 1);
function update() {
  const url = new URL(location.href);
  for (const [key, value] of Object.entries({
    wet: +wet,
    ssr: +ssr,
    plane: +planar,
    grade: +graded,
    i: index,
    t: travel,
    yaw,
    zoom,
  }))
    url.searchParams.set(key, value);
  url.searchParams.set('renderer', reference ? 'babylon' : 'three');
  $('#switch').href = url.href;
  $('#switch').textContent = reference ? 'Ver Babylon.js · WebGPU' : 'Ver Three.js · WebGL 2';
  url.searchParams.set('renderer', enhanced ? 'babylon' : 'v2');
  $('#variant').href = url.href;
  $('#variant').textContent = enhanced ? 'Ver Babylon original' : 'Ver Babylon v2';
  $('#plane').hidden = !enhanced;
  $('#plane').disabled = !wet;
  $('#plane').ariaPressed = String(planar && wet);
  $('#grade').hidden = !enhanced;
  $('#grade').ariaPressed = String(graded);
  $('#ssr').ariaPressed = String(ssr);
  $('#wet').ariaPressed = String(wet);
  $('#play').textContent = playing ? 'Pausar' : 'Recorrer';
  Array.from($('#poses').children, (button, i) => {
    button.ariaPressed = String(i === index);
  });
}
const next = () => new Promise((resolve) => requestAnimationFrame(resolve));
async function start() {
  update();
  if (test) document.body.classList.add('clean');
  if (!reference && !navigator.gpu)
    throw Error('WebGPU no disponible. Usá HTTPS o localhost en un navegador compatible.');
  const canvas = $('canvas'),
    data = await district(enhanced);
  const engine = await (reference ? three : babylon)(canvas, data, ssr, { enhanced, graded, planar });
  $('#engine').textContent = engine.name;
  function pose() {
    const p = shot(index, travel);
    const x = p.eye[0] - p.aim[0],
      z = p.eye[2] - p.aim[2];
    p.eye[0] = p.aim[0] + zoom * (x * Math.cos(yaw) + z * Math.sin(yaw));
    p.eye[2] = p.aim[2] + zoom * (z * Math.cos(yaw) - x * Math.sin(yaw));
    engine.setPose(p);
  }
  function render() {
    pose();
    engine.draw();
    update();
  }
  pose();
  engine.wet(wet);
  await engine.present();
  let phase = Math.asin(travel / 1.5),
    last = 0,
    queued = false;
  function schedule() {
    if (queued || busy) return;
    queued = true;
    requestAnimationFrame((now) => {
      queued = false;
      if (busy) return;
      if (playing) {
        if (last) phase += (now - last) * 0.00055;
        travel = 1.5 * Math.sin(phase);
        last = now;
        schedule();
      }
      render();
    });
  }
  poses.forEach(([name], i) => {
    const button = document.createElement('button');
    button.textContent = name;
    button.onclick = () => {
      index = i;
      travel = yaw = phase = 0;
      zoom = 1;
      schedule();
    };
    $('#poses').append(button);
  });
  $('#play').onclick = () => {
    playing = !playing;
    last = 0;
    schedule();
  };
  // A change of material defines may compile new pipelines asynchronously.
  // Keep the previous camera and wait for the complete frame, even at rest.
  function lock(value) {
    busy = value;
    for (const node of document.querySelectorAll('header,footer,canvas')) node.inert = value;
  }
  async function change(apply) {
    lock(true);
    try {
      apply();
      update();
      await engine.present();
    } finally {
      lock(false);
      last = 0;
      schedule();
    }
  }
  $('#wet').onclick = () => change(() => engine.wet((wet = !wet)));
  $('#plane').onclick = () => change(() => engine.planar((planar = !planar)));
  $('#grade').onclick = () => change(() => engine.grade((graded = !graded)));
  $('#ssr').onclick = () => {
    engine.ssr((ssr = !ssr));
    schedule();
  };
  canvas.onpointerdown = (e) => canvas.setPointerCapture(e.pointerId);
  canvas.onpointermove = (e) => {
    if (canvas.hasPointerCapture(e.pointerId)) {
      yaw = clamp(yaw - e.movementX * 0.005, -Math.PI, Math.PI);
      schedule();
    }
  };
  canvas.onwheel = (e) => {
    zoom = clamp(zoom * Math.exp(e.deltaY * 0.001), 0.7, 1.5);
    schedule();
  };
  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyH') document.body.classList.toggle('clean');
  });
  window.addEventListener('resize', () => {
    engine.resize();
    schedule();
  });
  const save = results();
  const triangles = data.groups.reduce((sum, g) => sum + g.indices.length / 3, 0);
  $('#measure').disabled = false;
  $('#measure').onclick = async () => {
    playing = false;
    lock(true);
    const controller = new AbortController();
    const cancel = () => controller.abort();
    window.addEventListener('resize', cancel);
    document.addEventListener('visibilitychange', cancel);
    const status = $('#progress');
    status.hidden = false;
    status.textContent = 'Preparando el recorrido…';
    try {
      const row = await measure(
        engine,
        shot,
        { wet, ssr, planar: enhanced && wet && planar, graded: enhanced && graded, triangles },
        (t) => {
          const label = 'Midiendo · ' + t + ' s';
          if (label !== status.textContent) status.textContent = label;
        },
        controller.signal
      );
      save(row);
      status.hidden = true;
    } catch (error) {
      status.textContent = error.message;
      setTimeout(() => {
        if (!busy) status.hidden = true;
      }, 4500);
    } finally {
      window.removeEventListener('resize', cancel);
      document.removeEventListener('visibilitychange', cancel);
      lock(false);
      last = 0;
      schedule();
    }
  };
  $('#status').hidden = true;
  update();
  if (test) {
    window.study = {
      stats: () => ({
        ...engine.stats(),
        enhanced,
        graded: enhanced && graded,
        wet,
        index,
        travel,
        triangles,
      }),
      async frame(i, t, reflections = true, rain = true, plane = true, color = true) {
        index = i;
        travel = t;
        engine.ssr((ssr = reflections));
        const reload = enhanced && (rain !== wet || plane !== planar || color !== graded);
        if (enhanced && plane !== planar) engine.planar((planar = plane));
        if (enhanced && color !== graded) engine.grade((graded = color));
        if (wet !== rain) engine.wet((wet = rain));
        if (reload) {
          pose();
          await engine.present();
        } else render();
        await next();
        await next();
        return this.stats();
      },
    };
    console.log('ready', window.study.stats());
    window.ready = true;
  }
}
start().catch((error) => {
  console.error(error.stack || error);
  $('#engine').textContent = 'Sin imagen';
  $('#status span').textContent = error.message + ' Podés cambiar de motor arriba.';
  document.body.classList.remove('clean');
  if (test) window.failed = true;
});
